#!/usr/bin/env python3
"""Offline OCR and heuristic study-material analyzer for scanned textbooks.

Zero external pip dependencies (Python 3.12 stdlib only).
Uses Windows 10/11 built-in OCR via ``tools/win_ocr.ps1`` and caches OCR text
per book in ``<repo_root>/local_ocr_cache/<book_id>.json``.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_CACHE_DIR = ROOT_DIR / "local_ocr_cache"
WIN_OCR_SCRIPT = Path(__file__).resolve().parent / "win_ocr.ps1"

SELF_CHECK_CHOICES = [
    "완벽히 풀이 가능",
    "힌트 보고 풀이 가능",
    "공식/개념 다시 복습 필요",
    "아직 모름 (오답노트 추가)",
]

_TOC_PAGE_HINT_RE = re.compile(
    r"(?:목\s*차|차\s*례|table\s+of\s+contents|\bcontents\b)",
    re.IGNORECASE,
)

_CHAPTER_HEADING_RE = re.compile(
    r"^(?:"
    r"제\s*\d+\s*[장부편절]|"
    r"\d+\s*장(?:\s|$|[.:])|"
    r"(?:chapter|part|section|unit)\s+[0-9ivx]+(?:\s|$|[.:])|"
    r"부록\s*[A-Z0-9]?|"
    r"\d+\.\d+(?:\.\d+)?(?:\s|$)"
    r")",
    re.IGNORECASE,
)

_TOC_STRUCTURED_LINE_RE = re.compile(
    r"^(?P<prefix>"
    r"제\s*\d+\s*[장부편절]|"
    r"\d+\s*장|"
    r"(?:chapter|part|section|unit)\s+[0-9ivx]+|"
    r"부록\s*[A-Z0-9]?|"
    r"\d+\.\d+(?:\.\d+)?"
    r")\s*[:.\-]?\s*(?P<title>.+?)(?:[\s.·…•\-_]{2,}|\s+)(?P<page>\d{1,4})\s*$",
    re.IGNORECASE,
)

_TOC_LEADER_LINE_RE = re.compile(
    r"^(?P<title>[^\d\s].{1,90}?)\s*(?:[.·…•_]{2,}|\s{3,})\s*(?P<page>\d{1,4})\s*$"
)

_TOC_STANDALONE_NUM_RE = re.compile(r"^\s*(\d{1,4})\s*$")

_TOC_SECTION_ONLY_RE = re.compile(r"^\s*(\d{1,2}\.\d{1,2}(?:\.\d{1,2})?)\s*$")

_ROMAN_NUMERAL_RE = re.compile(r"^[IVXLCDM]+$", re.IGNORECASE)

_TOC_NOISE_TITLES = frozenset({"차례", "목차", "contents", "table of contents"})

_CONCEPT_KEYWORD_RE = re.compile(
    r"(?:정의|정리|공식|성질|법칙|원리|규칙|보조정리|따름정리|핵심|요약|"
    r"\btheorem\b|\bdefinition\b|\bformula\b|\blaw\b|\bproperty\b|\blemma\b|\bcorollary\b)",
    re.IGNORECASE,
)

_PROBLEM_START_RE = re.compile(
    r"^(?:"
    r"(?:예\s*제|문\s*제|연\s*습\s*문\s*제|확\s*인\s*문\s*제|유\s*제|응\s*용\s*문\s*제|"
    r"example|problem|exercise)\s*[0-9]+(?:[.\-][0-9]+)?|"
    r"(?:예\s*제|문\s*제|연\s*습\s*문\s*제)\b"
    r")",
    re.IGNORECASE,
)

_SOLUTION_START_RE = re.compile(
    r"^(?:풀\s*이|해\s*설|해\s*답|정\s*답|답|solution|answer)\b\s*[:.\-]?",
    re.IGNORECASE,
)

_NUMBERED_PROBLEM_RE = re.compile(r"^(?:\d{1,2}[.)]|\(\d{1,2}\))\s+(.{8,})")

_FORMULA_RE = re.compile(r"[A-Za-z가-힣0-9)\]]\s*=\s*[^\s=]")

_YEAR_NOISE_RE = re.compile(r"(?:©|copyright|초판|개정|발행|인쇄|isbn|년)", re.IGNORECASE)


def _safe_book_id(book_id: str) -> str:
    cleaned = str(book_id or "").strip()
    if not cleaned or "/" in cleaned or "\\" in cleaned or ".." in cleaned:
        raise ValueError(f"Invalid book_id: {book_id!r}")
    return cleaned


def _get_cache_path(book_id: str, cache_dir: Path | None = None) -> Path:
    safe_id = _safe_book_id(book_id)
    base_dir = Path(cache_dir) if cache_dir is not None else DEFAULT_CACHE_DIR
    return base_dir / f"{safe_id}.json"


def _load_book_cache(book_id: str, cache_dir: Path | None = None) -> dict[str, Any]:
    cache_path = _get_cache_path(book_id, cache_dir)
    if not cache_path.is_file():
        return {"bookId": _safe_book_id(book_id), "pages": {}}
    try:
        data = json.loads(cache_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"bookId": _safe_book_id(book_id), "pages": {}}
    if not isinstance(data, dict):
        return {"bookId": _safe_book_id(book_id), "pages": {}}
    pages = data.get("pages")
    if not isinstance(pages, dict):
        pages = {}
    return {"bookId": _safe_book_id(book_id), "pages": pages}


def _save_book_cache(book_id: str, cache_data: dict[str, Any], cache_dir: Path | None = None) -> Path:
    cache_path = _get_cache_path(book_id, cache_dir)
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(cache_data, ensure_ascii=False, indent=2)
    fd, tmp_name = tempfile.mkstemp(prefix=".ocr_cache_", suffix=".tmp", dir=str(cache_path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(payload)
        os.replace(tmp_name, cache_path)
    finally:
        if os.path.exists(tmp_name):
            try:
                os.remove(tmp_name)
            except OSError:
                pass
    return cache_path


def _build_page_index(book: dict[str, Any]) -> dict[int, dict[str, Any]]:
    """Map pageNum -> {pageNum, name, relPath, absPath, chapterId}."""
    source_dir = Path(str(book.get("sourceDir") or ""))
    index: dict[int, dict[str, Any]] = {}
    chapters = book.get("chapters") or []
    for ch in chapters:
        if not isinstance(ch, dict):
            continue
        ch_id = str(ch.get("id") or "")
        for p in ch.get("pages") or []:
            if not isinstance(p, dict):
                continue
            page_num = p.get("pageNum")
            if not isinstance(page_num, int):
                continue
            rel_path = str(p.get("relPath") or p.get("name") or "")
            name = str(p.get("name") or Path(rel_path).name)
            abs_path = str((source_dir / Path(rel_path)).resolve()) if rel_path else ""
            index[page_num] = {
                "pageNum": page_num,
                "name": name,
                "relPath": rel_path,
                "absPath": abs_path,
                "chapterId": ch_id,
            }
    return index


def _normalize_lines(raw_lines: Any, fallback_text: str = "") -> list[str]:
    if isinstance(raw_lines, list):
        return [str(line) for line in raw_lines if line is not None]
    if isinstance(raw_lines, str):
        return [raw_lines] if raw_lines else []
    if fallback_text:
        return fallback_text.splitlines()
    return []


def _run_win_ocr_batch(image_paths: list[str]) -> dict[str, dict[str, Any]]:
    if not image_paths:
        return {}
    if not WIN_OCR_SCRIPT.is_file():
        raise FileNotFoundError(f"win_ocr.ps1 not found at {WIN_OCR_SCRIPT}")

    with tempfile.TemporaryDirectory(prefix="studyhub_ocr_") as tmp_dir:
        tmp_path = Path(tmp_dir)
        in_json = tmp_path / "input.json"
        out_json = tmp_path / "output.json"
        in_json.write_text(json.dumps(image_paths, ensure_ascii=False), encoding="utf-8")

        cmd = [
            "powershell",
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(WIN_OCR_SCRIPT),
            "-InputJson",
            str(in_json),
            "-OutputJson",
            str(out_json),
        ]
        result = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
        )
        if result.returncode != 0:
            err_msg = (result.stderr or result.stdout or "").strip()
            raise RuntimeError(f"win_ocr.ps1 failed (exit {result.returncode}): {err_msg}")
        if not out_json.is_file():
            raise RuntimeError("win_ocr.ps1 did not produce an output JSON file")

        raw = json.loads(out_json.read_text(encoding="utf-8-sig"))
        if not isinstance(raw, dict):
            return {}
        return raw


def ocr_book_pages(
    book: dict[str, Any],
    page_nums: list[int],
    cache_dir: Path | None = None,
) -> dict[int, dict[str, Any]]:
    """Run batch Windows OCR only on uncached page_nums, persist cache, and return results."""
    book_id = _safe_book_id(str(book.get("id") or ""))
    page_index = _build_page_index(book)

    unique_pages = sorted({int(p) for p in page_nums if int(p) in page_index})
    if not unique_pages:
        return {}

    cache_data = _load_book_cache(book_id, cache_dir)
    cached_pages: dict[str, Any] = cache_data["pages"]

    uncached_nums = [p for p in unique_pages if str(p) not in cached_pages]
    if uncached_nums:
        paths_to_ocr: list[str] = []
        path_to_page_num: dict[str, int] = {}
        for p in uncached_nums:
            abs_path = page_index[p]["absPath"]
            paths_to_ocr.append(abs_path)
            path_to_page_num[abs_path] = p

        batch_result = _run_win_ocr_batch(paths_to_ocr)
        for abs_path, p in path_to_page_num.items():
            entry = batch_result.get(abs_path)
            if not isinstance(entry, dict):
                entry = {}
            text = str(entry.get("text") or "")
            lines = _normalize_lines(entry.get("lines"), fallback_text=text)
            if not text and lines:
                text = "\n".join(lines)
            cached_pages[str(p)] = {
                "name": page_index[p]["name"],
                "text": text,
                "lines": lines,
            }

        _save_book_cache(book_id, cache_data, cache_dir)

    output: dict[int, dict[str, Any]] = {}
    for p in unique_pages:
        stored = cached_pages.get(str(p)) or {}
        text = str(stored.get("text") or "")
        lines = _normalize_lines(stored.get("lines"), fallback_text=text)
        output[p] = {
            "name": str(stored.get("name") or page_index[p]["name"]),
            "text": text,
            "lines": lines,
        }
    return output


def _clean_toc_title(raw_title: str) -> str:
    title = re.sub(r"[\s.·…•\-_]+$", "", raw_title).strip()
    title = re.sub(r"\s{2,}", " ", title)
    return title


def _is_plausible_toc_title(title: str) -> bool:
    if len(title) < 2 or len(title) > 100:
        return False
    if _YEAR_NOISE_RE.search(title):
        return False
    meaningful = re.findall(r"[A-Za-z가-힣]", title)
    return len(meaningful) >= 2


def _is_columnar_toc_title(line: str) -> bool:
    stripped = line.strip()
    if not stripped or len(stripped) > 85:
        return False
    if stripped.lower() in _TOC_NOISE_TITLES:
        return False
    if _TOC_STANDALONE_NUM_RE.match(stripped) or _TOC_SECTION_ONLY_RE.match(stripped):
        return False
    if _ROMAN_NUMERAL_RE.fullmatch(stripped):
        return False
    return _is_plausible_toc_title(stripped)


def _extract_columnar_toc_entries(
    lines: list[str],
    src_page: int,
    total_pages: int,
) -> list[dict[str, Any]]:
    """Pair columnar OCR TOC blocks: [optional section nums] -> [titles] -> [page nums]."""
    entries: list[dict[str, Any]] = []
    n = len(lines)
    i = 0

    while i < n:
        # Collect optional contiguous section-number column (e.g. '9.2', '9.3', ...)
        sec_nums: list[str] = []
        j = i
        while j < n and _TOC_SECTION_ONLY_RE.match(lines[j]):
            sec_nums.append(lines[j].strip())
            j += 1

        # Skip single noise tokens like '0' between section numbers and titles
        while j < n and re.fullmatch(r"[0-9]{1}", lines[j].strip()) and sec_nums:
            j += 1

        # Collect contiguous title column
        titles: list[str] = []
        t_start = j
        while j < n and _is_columnar_toc_title(lines[j]):
            titles.append(_clean_toc_title(lines[j]))
            j += 1

        # Collect contiguous page-number column
        nums: list[int] = []
        while j < n:
            m_num = _TOC_STANDALONE_NUM_RE.match(lines[j])
            if not m_num:
                break
            val = int(m_num.group(1))
            if 1 <= val <= total_pages:
                nums.append(val)
            j += 1

        if len(titles) >= 3 and len(nums) >= 3:
            # Find the longest mostly non-decreasing prefix of page numbers
            mono_nums: list[int] = []
            for val in nums:
                if not mono_nums or val >= mono_nums[-1]:
                    mono_nums.append(val)
                elif len(mono_nums) <= 2 and val < mono_nums[-1]:
                    # Leading chapter number before page 1 (e.g., '2', '1', '2', '13', ...)
                    mono_nums = [val]
                else:
                    break

            # If first two numbers are identical (chapter start + first section '개요'), skip duplicate
            if len(mono_nums) > len(titles) and len(mono_nums) >= 2 and mono_nums[0] == mono_nums[1]:
                mono_nums = mono_nums[1:]

            pair_count = min(len(titles), len(mono_nums))
            # Align section numbers if present: skip '개요' if sec_nums starts at X.2
            sec_offset = 1 if (sec_nums and titles and titles[0] == "개요" and sec_nums[0].endswith(".2")) else 0

            for k in range(pair_count):
                title = titles[k]
                sec_idx = k - sec_offset
                if 0 <= sec_idx < len(sec_nums) and not title.startswith("복습문제"):
                    title = f"{sec_nums[sec_idx]} {title}"
                entries.append(
                    {
                        "title": title,
                        "pageNum": mono_nums[k],
                        "sourcePage": int(src_page),
                    }
                )
            i = j
        else:
            i = max(i + 1, t_start + 1) if t_start > i else i + 1

    return entries


def extract_toc_from_pages(
    ocr_pages: dict[int, dict[str, Any]],
    total_pages: int,
) -> list[dict[str, Any]]:
    """Parse Table of Contents entries from OCR'd front pages."""
    if total_pages < 1 or not ocr_pages:
        return []

    raw_entries: list[dict[str, Any]] = []
    sorted_source_pages = sorted(ocr_pages.keys())

    # First pass: determine which pages look like TOC pages
    toc_like_pages: set[int] = set()
    for src_page in sorted_source_pages:
        page_data = ocr_pages[src_page] or {}
        lines = _normalize_lines(page_data.get("lines"), str(page_data.get("text") or ""))
        joined = "\n".join(lines)
        if _TOC_PAGE_HINT_RE.search(joined):
            toc_like_pages.add(src_page)
            continue
        structured_hits = 0
        section_only_hits = 0
        num_only_hits = 0
        for line in lines:
            stripped = line.strip()
            if _TOC_STRUCTURED_LINE_RE.match(stripped) or _TOC_LEADER_LINE_RE.match(stripped):
                structured_hits += 1
            elif _TOC_SECTION_ONLY_RE.match(stripped):
                section_only_hits += 1
            elif _TOC_STANDALONE_NUM_RE.match(stripped):
                num_only_hits += 1
        if structured_hits >= 3 or (section_only_hits >= 3 and num_only_hits >= 3):
            toc_like_pages.add(src_page)

    # Include pages adjacent to detected TOC pages (multi-page TOCs often omit the header on page 2+)
    if toc_like_pages:
        expanded = set(toc_like_pages)
        for p in list(toc_like_pages):
            if (p + 1) in ocr_pages:
                expanded.add(p + 1)
        candidate_pages = sorted(expanded)
    else:
        candidate_pages = sorted_source_pages

    for src_page in candidate_pages:
        page_data = ocr_pages[src_page] or {}
        lines = [line.strip() for line in _normalize_lines(page_data.get("lines"), str(page_data.get("text") or ""))]
        lines = [line for line in lines if line]
        page_entries_before = len(raw_entries)
        i = 0
        while i < len(lines):
            line = lines[i]
            matched_title: str | None = None
            matched_page: int | None = None

            m_struct = _TOC_STRUCTURED_LINE_RE.match(line)
            if m_struct:
                prefix = re.sub(r"\s+", " ", m_struct.group("prefix").strip())
                body = _clean_toc_title(m_struct.group("title"))
                page_val = int(m_struct.group("page"))
                if 1 <= page_val <= total_pages and _is_plausible_toc_title(body):
                    matched_title = f"{prefix} {body}".strip()
                    matched_page = page_val

            if matched_title is None:
                m_leader = _TOC_LEADER_LINE_RE.match(line)
                if m_leader:
                    body = _clean_toc_title(m_leader.group("title"))
                    page_val = int(m_leader.group("page"))
                    if 1 <= page_val <= total_pages and _is_plausible_toc_title(body):
                        matched_title = body
                        matched_page = page_val

            # Handle OCR splitting heading and page number across two consecutive lines
            if matched_title is None and _CHAPTER_HEADING_RE.match(line) and (i + 1) < len(lines):
                m_next_num = _TOC_STANDALONE_NUM_RE.match(lines[i + 1])
                if m_next_num:
                    page_val = int(m_next_num.group(1))
                    body = _clean_toc_title(line)
                    if 1 <= page_val <= total_pages and _is_plausible_toc_title(body):
                        matched_title = body
                        matched_page = page_val
                        i += 1

            if matched_title is not None and matched_page is not None:
                raw_entries.append(
                    {
                        "title": matched_title,
                        "pageNum": matched_page,
                        "sourcePage": int(src_page),
                    }
                )
            i += 1

        # Fallback for columnar OCR TOC pages where titles and page numbers appear in separate blocks
        if src_page in toc_like_pages and (len(raw_entries) - page_entries_before) < 3:
            raw_entries.extend(_extract_columnar_toc_entries(lines, src_page, total_pages))

    # Deduplicate by (pageNum, normalized_title) while keeping the cleanest/first entry
    deduped: list[dict[str, Any]] = []
    seen_keys: set[tuple[int, str]] = set()
    for entry in raw_entries:
        norm = re.sub(r"[\s.:_\-]+", "", entry["title"]).lower()
        key = (entry["pageNum"], norm)
        if key in seen_keys:
            continue
        seen_keys.add(key)
        deduped.append(entry)

    deduped.sort(key=lambda item: (item["pageNum"], item["sourcePage"], item["title"]))
    return deduped


def _clean_ocr_line(line: str) -> str:
    cleaned = re.sub(r"\s+", " ", line).strip()
    return cleaned


def _is_meaningful_line(line: str) -> bool:
    if len(line) < 4:
        return False
    chars = re.findall(r"[A-Za-z가-힣0-9]", line)
    if len(chars) < 3:
        return False
    # Ignore pure page numbers or header/footer digits
    if re.fullmatch(r"[\d\s\-/|]+", line):
        return False
    return True


def _extract_heading_entries_from_page(page_num: int, lines: list[str]) -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = []
    seen: set[str] = set()
    for line in lines:
        if len(line) > 80:
            continue
        if _CHAPTER_HEADING_RE.match(line):
            cleaned = _clean_toc_title(line)
            if _is_plausible_toc_title(cleaned):
                norm = re.sub(r"\s+", "", cleaned).lower()
                if norm not in seen:
                    seen.add(norm)
                    entries.append(
                        {
                            "title": cleaned,
                            "pageNum": int(page_num),
                            "sourcePage": int(page_num),
                        }
                    )
    return entries


def _extract_page_summary(page_num: int, lines: list[str]) -> tuple[str, list[str]]:
    heading = ""
    bullets: list[str] = []
    for line in lines:
        if not heading and len(line) <= 60 and (_CHAPTER_HEADING_RE.match(line) or _CONCEPT_KEYWORD_RE.search(line)):
            heading = line
        if _CONCEPT_KEYWORD_RE.search(line) or _FORMULA_RE.search(line) or _CHAPTER_HEADING_RE.match(line):
            if line not in bullets:
                bullets.append(line)
        if len(bullets) >= 4:
            break

    if not bullets:
        for line in lines:
            if len(line) >= 10:
                bullets.append(line)
            if len(bullets) >= 3:
                break

    if not heading and bullets:
        heading = bullets[0][:60]

    return heading, bullets


def _extract_cards_from_page(
    book_id: str,
    book_title: str,
    page_num: int,
    lines: list[str],
) -> list[tuple[int, dict[str, Any]]]:
    """Return list of (priority_score, card_dict) extracted heuristically from a page."""
    candidates: list[tuple[int, dict[str, Any]]] = []
    deck_name = f"{book_title} (자동추출)"
    source_id = f"scan-{book_id}-p{page_num}"

    for idx, line in enumerate(lines):
        # 1. Explicit definition / theorem / formula / law keywords (highest signal)
        if _CONCEPT_KEYWORD_RE.search(line):
            context_lines = [l for l in lines[idx + 1 : idx + 4] if _is_meaningful_line(l)]
            if ":" in line or "—" in line or "-" in line:
                parts = re.split(r"[:—]", line, maxsplit=1)
                if len(parts) == 2 and len(parts[0].strip()) >= 3 and len(parts[1].strip()) >= 5:
                    front = f"[p.{page_num}] {parts[0].strip()}이란?"
                    back = " ".join([parts[1].strip()] + context_lines[:2]).strip()
                else:
                    front = f"[p.{page_num}] {line}"
                    back = " ".join(context_lines[:3]).strip() or line
            else:
                front = f"[p.{page_num}] {line}"
                back = " ".join(context_lines[:3]).strip()
            if back and back != front and len(back) >= 6:
                candidates.append(
                    (
                        100,
                        {
                            "deck": deck_name,
                            "front": front[:200],
                            "back": back[:450],
                            "hint": f"{book_title} p.{page_num}",
                            "sourceType": "scan-auto",
                            "sourceId": source_id,
                            "tags": [book_title, "자동분석", "핵심개념", f"p.{page_num}"],
                        },
                    )
                )
            continue

        # 2. Formula / equation lines (high signal)
        if _FORMULA_RE.search(line) and 5 <= len(line) <= 120:
            prev_line = lines[idx - 1] if idx > 0 else ""
            next_line = lines[idx + 1] if (idx + 1) < len(lines) else ""
            if prev_line and len(prev_line) >= 6 and not _FORMULA_RE.search(prev_line):
                front = f"[p.{page_num}] 다음 내용의 핵심 공식/관계식은?\n{prev_line[:140]}"
                back = line if not next_line else f"{line}\n({next_line[:140]})"
                candidates.append(
                    (
                        85,
                        {
                            "deck": deck_name,
                            "front": front[:220],
                            "back": back[:450],
                            "hint": f"{book_title} p.{page_num} 공식",
                            "sourceType": "scan-auto",
                            "sourceId": source_id,
                            "tags": [book_title, "자동분석", "공식", f"p.{page_num}"],
                        },
                    )
                )
            continue

        # 3. Section headings with explanatory following lines (medium signal)
        if _CHAPTER_HEADING_RE.match(line) and len(line) <= 75:
            expl = [l for l in lines[idx + 1 : idx + 4] if _is_meaningful_line(l)]
            if expl:
                front = f"[p.{page_num}] '{line}'의 핵심 내용을 설명하시오."
                back = " ".join(expl[:3])
                candidates.append(
                    (
                        70,
                        {
                            "deck": deck_name,
                            "front": front[:200],
                            "back": back[:450],
                            "hint": f"{book_title} p.{page_num}",
                            "sourceType": "scan-auto",
                            "sourceId": source_id,
                            "tags": [book_title, "자동분석", "단원핵심", f"p.{page_num}"],
                        },
                    )
                )

    return candidates


def _extract_questions_from_page(
    book_id: str,
    book_title: str,
    chapter_id: str,
    page_num: int,
    lines: list[str],
) -> list[dict[str, Any]]:
    questions: list[dict[str, Any]] = []
    in_exercise_section = any(
        re.search(r"(?:연습문제|확인문제|종합문제|exercises?\b|problems?\b)", l, re.IGNORECASE)
        for l in lines[:8]
    )

    i = 0
    while i < len(lines):
        line = lines[i]
        is_problem = bool(_PROBLEM_START_RE.match(line)) or (
            in_exercise_section and bool(_NUMBERED_PROBLEM_RE.match(line))
        )
        if not is_problem:
            i += 1
            continue

        problem_lines = [line]
        solution_lines: list[str] = []
        collecting_solution = False
        j = i + 1

        while j < len(lines) and (j - i) <= 10:
            nxt = lines[j]
            if _PROBLEM_START_RE.match(nxt) or (in_exercise_section and _NUMBERED_PROBLEM_RE.match(nxt)):
                break
            if _CHAPTER_HEADING_RE.match(nxt) and len(problem_lines) >= 2:
                break
            if _SOLUTION_START_RE.match(nxt):
                collecting_solution = True
                solution_lines.append(nxt)
            elif collecting_solution:
                solution_lines.append(nxt)
            else:
                problem_lines.append(nxt)
            j += 1

        question_text = " ".join(problem_lines).strip()
        if len(question_text) >= 10:
            explanation_text = (
                " ".join(solution_lines).strip()
                if solution_lines
                else f"교재 '{book_title}' p.{page_num} 원문 풀이를 확인하고 오답 시 SRS 복습 카드에 추가하세요."
            )
            questions.append(
                {
                    "subject": book_title,
                    "chapterId": chapter_id or f"scan-{book_id}",
                    "question": f"[p.{page_num}] {question_text[:400]}",
                    "choices": list(SELF_CHECK_CHOICES),
                    "answerIndex": 0,
                    "explanation": explanation_text[:500],
                    "tags": [book_title, "자동추출", "자가진단", f"p.{page_num}"],
                    "_pageNum": page_num,
                }
            )
        i = j

    return questions


def auto_generate_study_materials(
    book: dict[str, Any],
    ocr_pages: dict[int, dict[str, Any]],
) -> dict[str, Any]:
    """Generate heuristic summary, SRS cards, CBT self-check questions, and TOC headings."""
    book_id = _safe_book_id(str(book.get("id") or "book"))
    book_title = str(book.get("title") or book_id)
    page_index = _build_page_index(book)

    sorted_pages = sorted(ocr_pages.keys())
    summary_items: list[dict[str, Any]] = []
    summary_lines: list[str] = []
    scored_cards: list[tuple[int, int, dict[str, Any]]] = []
    raw_questions: list[dict[str, Any]] = []
    toc_entries: list[dict[str, Any]] = []

    for page_num in sorted_pages:
        page_data = ocr_pages[page_num] or {}
        raw_lines = _normalize_lines(page_data.get("lines"), str(page_data.get("text") or ""))
        lines = [_clean_ocr_line(l) for l in raw_lines]
        lines = [l for l in lines if _is_meaningful_line(l)]
        if not lines:
            continue

        heading, bullets = _extract_page_summary(page_num, lines)
        if bullets:
            summary_items.append(
                {
                    "pageNum": int(page_num),
                    "heading": heading,
                    "bullets": bullets,
                }
            )
            bullet_preview = " / ".join(b[:90] for b in bullets[:3])
            summary_lines.append(f"- **p.{page_num}**: {bullet_preview}")

        toc_entries.extend(_extract_heading_entries_from_page(page_num, lines))

        for score, card in _extract_cards_from_page(book_id, book_title, page_num, lines):
            scored_cards.append((score, int(page_num), card))

        ch_id = page_index.get(page_num, {}).get("chapterId", f"scan-{book_id}")
        raw_questions.extend(
            _extract_questions_from_page(book_id, book_title, ch_id, page_num, lines)
        )

    # Deduplicate and cap cards at 15 highest-signal items
    scored_cards.sort(key=lambda item: (-item[0], item[1]))
    final_cards: list[dict[str, Any]] = []
    seen_card_fronts: set[str] = set()
    for _, page_num, card in scored_cards:
        norm_front = re.sub(r"\s+", "", card["front"]).lower()
        if norm_front in seen_card_fronts:
            continue
        seen_card_fronts.add(norm_front)
        card_idx = len(final_cards) + 1
        card_with_id = {
            "id": f"card-auto-{book_id}-p{page_num}-{card_idx:02d}",
            **card,
        }
        final_cards.append(card_with_id)
        if len(final_cards) >= 15:
            break

    # Deduplicate and cap questions at 15 items
    final_questions: list[dict[str, Any]] = []
    seen_q_texts: set[str] = set()
    for q in raw_questions:
        norm_q = re.sub(r"\s+", "", q["question"]).lower()
        if norm_q in seen_q_texts:
            continue
        seen_q_texts.add(norm_q)
        p_num = q.pop("_pageNum", 0)
        q_idx = len(final_questions) + 1
        final_questions.append(
            {
                "id": f"q-auto-{book_id}-p{p_num}-{q_idx:02d}",
                **q,
            }
        )
        if len(final_questions) >= 15:
            break

    # Deduplicate TOC entries
    deduped_toc: list[dict[str, Any]] = []
    seen_toc: set[tuple[int, str]] = set()
    for entry in toc_entries:
        key = (entry["pageNum"], re.sub(r"\s+", "", entry["title"]).lower())
        if key in seen_toc:
            continue
        seen_toc.add(key)
        deduped_toc.append(entry)

    return {
        "bookId": book_id,
        "bookTitle": book_title,
        "summary": "\n".join(summary_lines),
        "summaryItems": summary_items,
        "cards": final_cards,
        "questions": final_questions,
        "tocEntries": deduped_toc,
    }


def search_cached_ocr(
    book_id: str,
    query: str,
    cache_dir: Path | None = None,
    limit: int = 30,
) -> list[dict[str, Any]]:
    """Case-insensitive search across cached OCR pages for a book."""
    q = (query or "").strip()
    if not q or limit < 1:
        return []

    cache_data = _load_book_cache(book_id, cache_dir)
    pages = cache_data.get("pages") or {}
    if not pages:
        return []

    q_lower = q.lower()
    results: list[dict[str, Any]] = []

    def _page_sort_key(item: tuple[str, Any]) -> int:
        try:
            return int(item[0])
        except ValueError:
            return 0

    for page_key, page_data in sorted(pages.items(), key=_page_sort_key):
        if not isinstance(page_data, dict):
            continue
        text = str(page_data.get("text") or "")
        if not text:
            continue
        idx = text.lower().find(q_lower)
        if idx == -1:
            continue

        start = max(0, idx - 45)
        end = min(len(text), idx + len(q) + 75)
        snippet = re.sub(r"\s+", " ", text[start:end]).strip()
        if start > 0:
            snippet = "..." + snippet
        if end < len(text):
            snippet = snippet + "..."

        try:
            page_num = int(page_key)
        except ValueError:
            continue

        results.append(
            {
                "pageNum": page_num,
                "name": str(page_data.get("name") or f"page-{page_num}"),
                "snippet": snippet,
            }
        )
        if len(results) >= limit:
            break

    return results


def analyze_book_toc(
    book: dict[str, Any],
    max_front_pages: int = 20,
    cache_dir: Path | None = None,
) -> dict[str, Any]:
    """OCR front pages of a book (using cache) and extract its Table of Contents."""
    book_id = _safe_book_id(str(book.get("id") or ""))
    book_title = str(book.get("title") or book_id)
    total_pages = int(book.get("totalPages") or len(_build_page_index(book)))
    if total_pages < 1:
        return {
            "bookId": book_id,
            "bookTitle": book_title,
            "scannedPages": 0,
            "totalPages": 0,
            "tocEntries": [],
        }

    end_page = min(max(1, int(max_front_pages)), total_pages)
    page_nums = list(range(1, end_page + 1))
    ocr_pages = ocr_book_pages(book, page_nums, cache_dir=cache_dir)
    toc_entries = extract_toc_from_pages(ocr_pages, total_pages=total_pages)

    return {
        "bookId": book_id,
        "bookTitle": book_title,
        "scannedPages": len(ocr_pages),
        "totalPages": total_pages,
        "tocEntries": toc_entries,
    }


def analyze_book_range(
    book: dict[str, Any],
    start_page: int,
    end_page: int,
    cache_dir: Path | None = None,
) -> dict[str, Any]:
    """OCR a page range (using cache) and generate summary, SRS cards, CBT questions, and headings."""
    total_pages = int(book.get("totalPages") or len(_build_page_index(book)))
    if total_pages < 1:
        raise ValueError("Book contains no pages")

    start = max(1, int(start_page))
    end = min(total_pages, int(end_page))
    if start > end:
        raise ValueError(f"Invalid page range: start_page ({start_page}) > end_page ({end_page})")

    page_nums = list(range(start, end + 1))
    ocr_pages = ocr_book_pages(book, page_nums, cache_dir=cache_dir)
    materials = auto_generate_study_materials(book, ocr_pages)
    materials["startPage"] = start
    materials["endPage"] = end
    materials["scannedPages"] = len(ocr_pages)
    return materials


def _cli() -> int:
    parser = argparse.ArgumentParser(description="OCR and auto-analyze a registered scanned textbook.")
    parser.add_argument("--registry", default=str(ROOT_DIR / "local_books.json"), help="Path to local_books.json")
    parser.add_argument("--book-id", required=True, help="Book ID in local_books.json")
    sub = parser.add_subparsers(dest="command", required=True)

    p_toc = sub.add_parser("toc", help="Extract Table of Contents from front pages")
    p_toc.add_argument("--max-front-pages", type=int, default=20)

    p_range = sub.add_parser("range", help="Analyze a range of pages for study materials")
    p_range.add_argument("--start", type=int, required=True)
    p_range.add_argument("--end", type=int, required=True)

    p_search = sub.add_parser("search", help="Search cached OCR text")
    p_search.add_argument("--query", required=True)
    p_search.add_argument("--limit", type=int, default=30)

    args = parser.parse_args()
    if args.command == "search":
        res = search_cached_ocr(args.book_id, args.query, limit=args.limit)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    reg_data = json.loads(Path(args.registry).read_text(encoding="utf-8"))
    books = reg_data.get("books") or []
    book = next((b for b in books if isinstance(b, dict) and b.get("id") == args.book_id), None)
    if book is None:
        raise SystemExit(f"Book not found in registry: {args.book_id}")

    if args.command == "toc":
        res = analyze_book_toc(book, max_front_pages=args.max_front_pages)
    else:
        res = analyze_book_range(book, start_page=args.start, end_page=args.end)

    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(_cli())
