#!/usr/bin/env python3
"""Local static HTTP server for StudyHub Offline PWA with proper MIME types."""

from __future__ import annotations

import argparse
import functools
import http.server
import mimetypes
import socketserver
import webbrowser
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent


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
    }

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()


class ReusableTCPServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True


def create_server(host: str = "127.0.0.1", port: int = 8765, directory: Path | None = None) -> ReusableTCPServer:
    target_dir = str((directory or ROOT_DIR).resolve())
    handler = functools.partial(StudyHubRequestHandler, directory=target_dir)
    return ReusableTCPServer((host, port), handler)


def main() -> None:
    mimetypes.add_type("application/javascript", ".mjs")
    mimetypes.add_type("application/manifest+json", ".webmanifest")

    parser = argparse.ArgumentParser(description="Serve StudyHub Offline PWA locally.")
    parser.add_argument("--host", default="127.0.0.1", help="Host address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Port number (default: 8765)")
    parser.add_argument("--open", action="store_true", help="Open StudyHub in default browser")
    args = parser.parse_args()

    server = create_server(args.host, args.port)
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
