#!/usr/bin/env python3
"""Local static HTTP server for StudyHub Offline PWA with proper MIME types."""

from __future__ import annotations

import argparse
import functools
import http.server
import json
import mimetypes
import shutil
import socketserver
import urllib.parse
import webbrowser
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent

IMAGE_MIME_FALLBACKS = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
}


class StudyHubRequestHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".mjs": "application/javascript; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".webmanifest": "application/manifest+json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".webp": "image/webp",
    }

    def __init__(
        self,
        *args: Any,
        directory: str | None = None,
        registry_path: Path | str | None = None,
        **kwargs: Any,
    ) -> None:
        self._registry_path = Path(registry_path).resolve() if registry_path is not None else None
        self._custom_cache_control: str | None = None
        super().__init__(*args, directory=directory, **kwargs)

    def end_headers(self) -> None:
        cache_control = getattr(self, "_custom_cache_control", None) or "no-cache"
        self.send_header("Cache-Control", cache_control)
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def _get_registry_path(self) -> Path:
        if self._registry_path is not None:
            return self._registry_path
        return Path(self.directory) / "local_books.json"

    def _load_local_books_registry(self) -> list[dict[str, Any]]:
        reg_path = self._get_registry_path()
        if not reg_path.is_file():
            return []
        try:
            data = json.loads(reg_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return []
        books = data.get("books") if isinstance(data, dict) else None
        if not isinstance(books, list):
            return []
        return [b for b in books if isinstance(b, dict)]

    def _handle_api_local_books(self, send_body: bool = True) -> None:
        raw_books = self._load_local_books_registry()
        public_books: list[dict[str, Any]] = []

        for book in raw_books:
            book_id = str(book.get("id", ""))
            quoted_book_id = urllib.parse.quote(book_id, safe="")
            public_book = {k: v for k, v in book.items() if k != "sourceDir"}

            public_chapters: list[dict[str, Any]] = []
            for chapter in book.get("chapters", []):
                if not isinstance(chapter, dict):
                    continue
                public_chapter = dict(chapter)
                public_pages: list[dict[str, Any]] = []
                for page in chapter.get("pages", []):
                    if not isinstance(page, dict):
                        continue
                    rel_path = str(page.get("relPath", ""))
                    public_page = dict(page)
                    public_page["url"] = (
                        f"/local-books/{quoted_book_id}/{urllib.parse.quote(rel_path)}"
                    )
                    public_pages.append(public_page)
                public_chapter["pages"] = public_pages
                public_chapters.append(public_chapter)

            public_book["chapters"] = public_chapters
            public_books.append(public_book)

        payload = json.dumps({"books": public_books}, ensure_ascii=False).encode("utf-8")
        self._custom_cache_control = "no-cache"
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        if send_body:
            self.wfile.write(payload)

    def _handle_local_book_image(self, url_path: str, send_body: bool = True) -> None:
        prefix = "/local-books/"
        remainder = url_path[len(prefix) :]
        if "/" not in remainder:
            self.send_error(404, "File not found")
            return

        raw_book_id, raw_rel_path = remainder.split("/", 1)
        book_id = urllib.parse.unquote(raw_book_id)
        rel_path = urllib.parse.unquote(raw_rel_path)

        if not book_id or not rel_path or "\x00" in rel_path:
            self.send_error(404, "File not found")
            return
        if rel_path.startswith(("/", "\\")) or Path(rel_path).is_absolute():
            self.send_error(404, "File not found")
            return

        books = self._load_local_books_registry()
        book = next((b for b in books if b.get("id") == book_id), None)
        if book is None or not book.get("sourceDir"):
            self.send_error(404, "Book not found")
            return

        source_root = Path(str(book["sourceDir"])).resolve()
        try:
            target_file = (source_root / rel_path).resolve()
        except (OSError, ValueError):
            self.send_error(404, "File not found")
            return

        if not target_file.is_relative_to(source_root) or not target_file.is_file():
            self.send_error(404, "File not found")
            return

        if target_file.suffix.lower() not in IMAGE_MIME_FALLBACKS:
            self.send_error(404, "File not found")
            return

        mime_type = IMAGE_MIME_FALLBACKS[target_file.suffix.lower()]
        file_size = target_file.stat().st_size

        self._custom_cache_control = "private, max-age=3600"
        self.send_response(200)
        self.send_header("Content-Type", mime_type)
        self.send_header("Content-Length", str(file_size))
        self.end_headers()
        if send_body:
            with target_file.open("rb") as fh:
                shutil.copyfileobj(fh, self.wfile)

    def do_GET(self) -> None:
        self._custom_cache_control = None
        url_path = urllib.parse.urlsplit(self.path).path
        if url_path == "/local_books.json":
            self.send_error(404, "File not found")
            return
        if url_path == "/api/local-books":
            self._handle_api_local_books(send_body=True)
            return
        if url_path.startswith("/local-books/"):
            self._handle_local_book_image(url_path, send_body=True)
            return
        super().do_GET()

    def do_HEAD(self) -> None:
        self._custom_cache_control = None
        url_path = urllib.parse.urlsplit(self.path).path
        if url_path == "/local_books.json":
            self.send_error(404, "File not found")
            return
        if url_path == "/api/local-books":
            self._handle_api_local_books(send_body=False)
            return
        if url_path.startswith("/local-books/"):
            self._handle_local_book_image(url_path, send_body=False)
            return
        super().do_HEAD()


class ReusableTCPServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True


def create_server(
    host: str = "127.0.0.1",
    port: int = 8765,
    directory: Path | None = None,
    registry_path: Path | str | None = None,
) -> ReusableTCPServer:
    target_dir = str((directory or ROOT_DIR).resolve())
    resolved_registry = Path(registry_path).resolve() if registry_path is not None else None
    handler = functools.partial(
        StudyHubRequestHandler,
        directory=target_dir,
        registry_path=resolved_registry,
    )
    return ReusableTCPServer((host, port), handler)


def main() -> None:
    mimetypes.add_type("application/javascript", ".mjs")
    mimetypes.add_type("application/manifest+json", ".webmanifest")
    mimetypes.add_type("image/webp", ".webp")

    parser = argparse.ArgumentParser(description="Serve StudyHub Offline PWA locally.")
    parser.add_argument("--host", default="127.0.0.1", help="Host address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Port number (default: 8765)")
    parser.add_argument("--open", action="store_true", help="Open StudyHub in default browser")
    parser.add_argument(
        "--registry",
        default=None,
        help="Optional path to local_books.json registry",
    )
    args = parser.parse_args()

    server = create_server(args.host, args.port, registry_path=args.registry)
    url = f"http://{args.host}:{args.port}/"
    print(f"StudyHub PWA serving at {url}")
    print("Press Ctrl+C to stop.")
    if args.open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping StudyHub server...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
