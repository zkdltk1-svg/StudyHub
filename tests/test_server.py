"""Automated tests for StudyHub Offline PWA (server, manifest, SW cache, and headless browser ES module suite)."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
import threading
import unittest
import urllib.request
from pathlib import Path

import serve

ROOT_DIR = Path(__file__).resolve().parent.parent
EDGE_PATHS = [
    Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
    Path(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"),
]


def find_edge() -> Path | None:
    for p in EDGE_PATHS:
        if p.exists():
            return p
    return None


class StudyHubServerAndPwaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.report_event = threading.Event()
        cls.report_payload: dict | None = None

        class TestHandler(serve.StudyHubRequestHandler):
            def do_POST(self) -> None:
                if self.path == "/__test_result":
                    length = int(self.headers.get("Content-Length", "0"))
                    body = self.rfile.read(length).decode("utf-8")
                    cls.report_payload = json.loads(body)
                    cls.report_event.set()
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(b"ok")
                    return
                self.send_error(404)

            def log_message(self, format: str, *args: object) -> None:
                pass

        import functools
        handler = functools.partial(TestHandler, directory=str(ROOT_DIR))
        cls.server = serve.ReusableTCPServer(("127.0.0.1", 0), handler)
        cls.port = cls.server.server_address[1]
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()

    def test_index_and_mime_types(self) -> None:
        checks = [
            ("/index.html", "text/html"),
            ("/manifest.webmanifest", "application/manifest+json"),
            ("/app/js/app.mjs", "application/javascript"),
            ("/app/js/srs.mjs", "application/javascript"),
            ("/app/css/style.css", "text/css"),
            ("/app/assets/icon.svg", "image/svg+xml"),
        ]
        for path, expected_mime in checks:
            with urllib.request.urlopen(f"{self.base_url}{path}") as resp:
                self.assertEqual(resp.status, 200, f"HTTP 200 expected for {path}")
                content_type = resp.headers.get("Content-Type", "")
                self.assertIn(expected_mime, content_type, f"MIME mismatch for {path}: {content_type}")

    def test_manifest_json_valid(self) -> None:
        manifest_path = ROOT_DIR / "manifest.webmanifest"
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        self.assertEqual(data["short_name"], "StudyHub")
        self.assertEqual(data["display"], "standalone")
        self.assertTrue(data["icons"], "At least one icon required")
        for icon in data["icons"]:
            icon_rel = icon["src"].lstrip("./")
            self.assertTrue((ROOT_DIR / icon_rel).exists(), f"Missing icon: {icon_rel}")

    def test_service_worker_precache_assets_exist_and_serve(self) -> None:
        sw_text = (ROOT_DIR / "sw.js").read_text(encoding="utf-8")
        match = re.search(r"PRECACHE_ASSETS\s*=\s*\[(.*?)\];", sw_text, re.S)
        self.assertIsNotNone(match, "PRECACHE_ASSETS array not found in sw.js")
        assets = re.findall(r'"([^"]+)"', match.group(1))
        self.assertGreaterEqual(len(assets), 10, "Expected at least 10 precache assets")
        for asset in assets:
            url_path = "/" + asset.lstrip("./")
            with urllib.request.urlopen(f"{self.base_url}{url_path}") as resp:
                self.assertEqual(resp.status, 200, f"Precache asset failed to serve: {asset}")

    def test_browser_es_module_suite_via_headless_edge(self) -> None:
        edge = find_edge()
        if edge is None:
            self.skipTest("Microsoft Edge not found for headless browser ES module tests")

        self.__class__.report_event.clear()
        self.__class__.report_payload = None
        url = f"{self.base_url}/tests/test_runner.html?report=1"
        user_data_dir = tempfile.mkdtemp(prefix="studyhub_edge_test_")
        proc = subprocess.Popen(
            [
                str(edge),
                "--headless=new",
                "--disable-gpu",
                "--no-sandbox",
                f"--user-data-dir={user_data_dir}",
                url,
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            finished = self.__class__.report_event.wait(timeout=20)
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
            shutil.rmtree(user_data_dir, ignore_errors=True)

        self.assertTrue(finished, "Timed out waiting for headless Edge ES module test report")
        summary = self.__class__.report_payload
        self.assertIsNotNone(summary, "No test report payload received")
        self.assertEqual(
            summary.get("failed"),
            0,
            f"Browser JS tests failed:\n{json.dumps(summary, ensure_ascii=False, indent=2)}",
        )
        self.assertGreaterEqual(summary.get("passed", 0), 6, "Expected at least 6 passing browser test suites")

    def test_scan_book_importer_and_local_books_api(self) -> None:
        from tools.import_scan_book import import_scan_folder

        tmp_root = Path(tempfile.mkdtemp(prefix="studyhub_scan_test_"))
        try:
            scan_dir = tmp_root / "sample_book"
            scan_dir.mkdir()
            (scan_dir / "page_10.jpg").write_bytes(b"\xff\xd8\xff\xd9")
            (scan_dir / "page_2.jpg").write_bytes(b"\xff\xd8\xff\xd9")
            (scan_dir / "page_1.jpg").write_bytes(b"\xff\xd8\xff\xd9")
            (tmp_root / "secret.txt").write_text("DO_NOT_LEAK", encoding="utf-8")

            reg_path = tmp_root / "local_books.json"
            book = import_scan_folder(
                scan_dir,
                title="테스트 스캔교재",
                pages_per_chapter=2,
                registry_path=reg_path,
            )
            self.assertEqual(book["totalPages"], 3)
            self.assertEqual(len(book["chapters"]), 2)
            # Natural sort order: page_1, page_2, page_10
            first_ch_names = [p["name"] for p in book["chapters"][0]["pages"]]
            self.assertEqual(first_ch_names, ["page_1.jpg", "page_2.jpg"])

            srv = serve.create_server("127.0.0.1", 0, ROOT_DIR, registry_path=reg_path)
            port = srv.server_address[1]
            t = threading.Thread(target=srv.serve_forever, daemon=True)
            t.start()
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/local-books") as resp:
                    self.assertEqual(resp.status, 200)
                    api_data = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(len(api_data["books"]), 1)
                api_book = api_data["books"][0]
                self.assertNotIn("sourceDir", api_book)
                img_url = api_book["chapters"][0]["pages"][0]["url"]

                with urllib.request.urlopen(f"http://127.0.0.1:{port}{img_url}") as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertIn("image/jpeg", resp.headers.get("Content-Type", ""))
                    self.assertEqual(resp.read(), b"\xff\xd8\xff\xd9")

                # Path traversal must be rejected with 404
                for bad_rel in ["../secret.txt", "%2e%2e/secret.txt", "..%5csecret.txt"]:
                    with self.assertRaises(urllib.error.HTTPError) as ctx:
                        urllib.request.urlopen(f"http://127.0.0.1:{port}/local-books/{book['id']}/{bad_rel}")
                    self.assertEqual(ctx.exception.code, 404)
            finally:
                srv.shutdown()
                srv.server_close()
        finally:
            shutil.rmtree(tmp_root, ignore_errors=True)

    def test_local_books_import_and_delete_post_apis(self) -> None:
        tmp_root = Path(tempfile.mkdtemp(prefix="studyhub_post_api_test_"))
        try:
            scan_dir = tmp_root / "scan_book"
            scan_dir.mkdir()
            dummy_jpg = b"\xff\xd8\xff\xd9"
            expected_files = ["1.jpg", "2.jpg", "10.jpg"]
            for name in expected_files:
                (scan_dir / name).write_bytes(dummy_jpg)

            reg_path = tmp_root / "local_books.json"

            srv = serve.create_server("127.0.0.1", 0, ROOT_DIR, registry_path=reg_path)
            port = srv.server_address[1]
            base = f"http://127.0.0.1:{port}"
            t = threading.Thread(target=srv.serve_forever, daemon=True)
            t.start()
            try:
                def post_json(path: str, payload: dict) -> tuple[int, dict]:
                    data = json.dumps(payload).encode("utf-8")
                    req = urllib.request.Request(
                        f"{base}{path}",
                        data=data,
                        headers={"Content-Type": "application/json"},
                        method="POST",
                    )
                    try:
                        with urllib.request.urlopen(req) as resp:
                            return resp.status, json.loads(resp.read().decode("utf-8"))
                    except urllib.error.HTTPError as err:
                        raw = err.read().decode("utf-8", errors="replace")
                        try:
                            return err.code, json.loads(raw)
                        except json.JSONDecodeError:
                            return err.code, {"raw": raw}

                # 1. Import valid folder via POST /api/local-books/import
                status, import_resp = post_json(
                    "/api/local-books/import",
                    {"folder": str(scan_dir), "title": "UI 임포트 테스트", "pagesPerChapter": 2},
                )
                self.assertEqual(status, 200)
                self.assertIs(import_resp.get("ok"), True)
                book = import_resp["book"]
                self.assertEqual(book["totalPages"], 3)
                book_id = book["id"]

                with urllib.request.urlopen(f"{base}/api/local-books") as resp:
                    self.assertEqual(resp.status, 200)
                    books_data = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(len(books_data["books"]), 1)
                self.assertEqual(books_data["books"][0]["id"], book_id)
                self.assertEqual(books_data["books"][0]["title"], "UI 임포트 테스트")
                self.assertEqual(books_data["books"][0]["totalPages"], 3)

                # 2. Import non-existent folder -> HTTP 400 and ok is False
                missing_dir = tmp_root / "nonexistent_folder"
                bad_status, bad_resp = post_json(
                    "/api/local-books/import",
                    {"folder": str(missing_dir), "title": "없는 폴더"},
                )
                self.assertEqual(bad_status, 400)
                self.assertIs(bad_resp.get("ok"), False)

                # 3. Delete imported book via POST /api/local-books/delete
                del_status, del_resp = post_json(
                    "/api/local-books/delete",
                    {"id": book_id},
                )
                self.assertEqual(del_status, 200)
                self.assertIs(del_resp.get("ok"), True)
                self.assertIs(del_resp.get("deleted"), True)

                with urllib.request.urlopen(f"{base}/api/local-books") as resp:
                    self.assertEqual(resp.status, 200)
                    after_del = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(after_del, {"books": []})

                # 4. Verify original .jpg files on disk remain untouched
                for name in expected_files:
                    file_path = scan_dir / name
                    self.assertTrue(file_path.exists(), f"Original file should still exist: {name}")
                    self.assertEqual(file_path.read_bytes(), dummy_jpg)
            finally:
                srv.shutdown()
                srv.server_close()
        finally:
            shutil.rmtree(tmp_root, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
