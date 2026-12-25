#!/usr/bin/env python3
"""Import a local folder of scanned book images into StudyHub's local_books.json registry.

Zero external dependencies (Python 3.12 stdlib only). Images are never copied;
only relative POSIX paths and metadata are indexed in local_books.json.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_REGISTRY_PATH = ROOT_DIR / "local_books.json"
SUPPORTED_IMAGE_EXTENSIONS = frozenset({".jpg", ".jpeg", ".png", ".webp", ".gif"})


def natural_sort_key(text: str) -> list[tuple[int, int | str]]:
    """Return a natural numeric sort key that safely compares mixed text and numbers."""
    parts = re.split(r"(\d+)", text)
    key: list[tuple[int, int | str]] = []
    for part in parts:
        if not part:
            continue
        if part.isdigit():
            key.append((0, int(part)))
        else:
            key.append((1, part.lower()))
    return key


def generate_book_id(title: str, explicit_id: str | None = None) -> str:
    """Return a URL-safe book slug id, defaulting to slugified title or sha1 fallback."""
    if explicit_id is not None:
        cleaned = explicit_id.strip()
        if not cleaned or "/" in cleaned or "\\" in cleaned or ".." in cleaned:
            raise ValueError(f"Invalid book id: {explicit_id!r}")
        return cleaned

    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    if slug:
        return slug

    digest = hashlib.sha1(title.encode("utf-8")).hexdigest()[:8]
    return f"book-{digest}"


def scan_image_files(folder: Path) -> list[Path]:
    """Recursively collect supported image files in natural numeric order."""
    candidates: list[tuple[str, Path]] = []
    for path in folder.rglob("*"):
        if path.is_file() and path.suffix.lower() in SUPPORTED_IMAGE_EXTENSIONS:
            rel_posix = path.relative_to(folder).as_posix()
            candidates.append((rel_posix, path))

    candidates.sort(key=lambda item: natural_sort_key(item[0]))
    return [path for _, path in candidates]


def build_chapters(
    book_id: str,
    folder: Path,
    image_files: list[Path],
    pages_per_chapter: int,
) -> list[dict[str, Any]]:
    """Group sorted image files into chapter buckets."""
    chapters: list[dict[str, Any]] = []
    total = len(image_files)

    for idx in range(0, total, pages_per_chapter):
        chunk = image_files[idx : idx + pages_per_chapter]
        order = (idx // pages_per_chapter) + 1
        start_page = idx + 1
        end_page = idx + len(chunk)
        pages = [
            {
                "pageNum": start_page + offset,
                "name": img_path.name,
                "relPath": img_path.relative_to(folder).as_posix(),
            }
            for offset, img_path in enumerate(chunk)
        ]
        chapters.append(
            {
                "id": f"scan-{book_id}-ch{order:02d}",
                "order": order,
                "title": f"Part {order} (p.{start_page} ~ p.{end_page})",
                "startPage": start_page,
                "endPage": end_page,
                "pages": pages,
            }
        )

    return chapters


def _load_registry(registry_file: Path) -> dict[str, Any]:
    if not registry_file.exists():
        return {"version": 1, "books": []}
    raw = json.loads(registry_file.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        return {"version": 1, "books": []}
    books = raw.get("books")
    if not isinstance(books, list):
        books = []
    return {"version": 1, "books": books}


def import_scan_folder(
    folder: str | Path,
    title: str | None = None,
    book_id: str | None = None,
    pages_per_chapter: int = 50,
    registry_path: str | Path | None = None,
) -> dict[str, Any]:
    """Scan a local image directory and register/update the book in local_books.json.

    Returns the imported book dictionary.
    """
    if pages_per_chapter < 1:
        raise ValueError("pages_per_chapter must be >= 1")

    folder_path = Path(folder).resolve()
    if not folder_path.exists():
        raise FileNotFoundError(f"Scan folder does not exist: {folder_path}")
    if not folder_path.is_dir():
        raise NotADirectoryError(f"Scan path is not a directory: {folder_path}")

    resolved_title = (title or folder_path.name).strip()
    if not resolved_title:
        raise ValueError("Book title cannot be empty")

    resolved_id = generate_book_id(resolved_title, explicit_id=book_id)
    image_files = scan_image_files(folder_path)
    if not image_files:
        raise ValueError(f"No supported image files found in: {folder_path}")

    chapters = build_chapters(resolved_id, folder_path, image_files, pages_per_chapter)
    book_entry: dict[str, Any] = {
        "id": resolved_id,
        "title": resolved_title,
        "sourceDir": str(folder_path),
        "totalPages": len(image_files),
        "pagesPerChapter": pages_per_chapter,
        "importedAt": datetime.now(timezone.utc).isoformat(),
        "chapters": chapters,
    }

    registry_file = Path(registry_path).resolve() if registry_path is not None else DEFAULT_REGISTRY_PATH
    registry = _load_registry(registry_file)

    books: list[dict[str, Any]] = registry["books"]
    replaced = False
    for i, existing in enumerate(books):
        if isinstance(existing, dict) and existing.get("id") == resolved_id:
            books[i] = book_entry
            replaced = True
            break
    if not replaced:
        books.append(book_entry)

    registry_file.parent.mkdir(parents=True, exist_ok=True)
    registry_file.write_text(
        json.dumps(registry, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return book_entry


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Index a local scanned book image folder into StudyHub's local_books.json."
    )
    parser.add_argument(
        "folder",
        help="Path to the scanned image directory.",
    )
    parser.add_argument(
        "--title",
        default=None,
        help="Book/subject title (defaults to folder basename).",
    )
    parser.add_argument(
        "--id",
        dest="book_id",
        default=None,
        help="Optional book slug id (defaults to slugified title or book-<sha1_8>).",
    )
    parser.add_argument(
        "--pages-per-chapter",
        type=int,
        default=50,
        help="Number of pages per chapter bucket (default: 50).",
    )
    parser.add_argument(
        "--registry",
        default=str(DEFAULT_REGISTRY_PATH),
        help=f"Path to registry JSON (default: {DEFAULT_REGISTRY_PATH}).",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)

    registry_file = Path(args.registry).resolve()
    try:
        book = import_scan_folder(
            folder=args.folder,
            title=args.title,
            book_id=args.book_id,
            pages_per_chapter=args.pages_per_chapter,
            registry_path=registry_file,
        )
    except (FileNotFoundError, NotADirectoryError, ValueError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    print(f"Imported scan book successfully:")
    print(f"  ID:       {book['id']}")
    print(f"  Title:    {book['title']}")
    print(f"  Pages:    {book['totalPages']}")
    print(f"  Chapters: {len(book['chapters'])}")
    print(f"  Registry: {registry_file}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
