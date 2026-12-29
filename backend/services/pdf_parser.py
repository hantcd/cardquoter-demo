"""
PDF Parser Service
==================
Extracts raw text from digital PDF statements using pdfplumber.
Scanned or image-only PDFs are detected and rejected (no OCR yet).

Raw text output from this service is passed to redaction.py before
any external API call. This service never calls external APIs.
"""

import logging
import pdfplumber

logger = logging.getLogger(__name__)

PAGE_SEPARATOR = "\n\n--- PAGE BREAK ---\n\n"

# Invented acquirers, matching the invented statements in samples/.
_ACQUIRER_PATTERNS = [
    ("northbank", ["Northbank Payments"]),
    ("harbour",   ["Harbour Acquiring"]),
]


def detect_acquirer(text: str) -> str:
    for acquirer, keywords in _ACQUIRER_PATTERNS:
        for kw in keywords:
            if kw in text:
                return acquirer
    return "unknown"


def is_scanned_pdf(pages_text: list[str]) -> bool:
    total_chars = sum(len(p) for p in pages_text)
    return total_chars < 100


def extract_text_from_pdf(file_path: str) -> dict:
    try:
        pages: list[str] = []

        with pdfplumber.open(file_path) as pdf:
            for page in pdf.pages:
                extracted = page.extract_text()
                pages.append(extracted if extracted is not None else "")

        raw_text = PAGE_SEPARATOR.join(pages)
        char_count = len(raw_text)
        acquirer = detect_acquirer(raw_text)
        scanned = is_scanned_pdf(pages)

        logger.info(
            "pdf_parser: acquirer=%s pages=%d chars=%d scanned=%s",
            acquirer, len(pages), char_count, scanned,
        )

        return {
            "success": True,
            "raw_text": raw_text,
            "pages": pages,
            "page_count": len(pages),
            "acquirer": acquirer,
            "is_scanned": scanned,
            "char_count": char_count,
            "error": None,
        }

    except Exception as exc:
        logger.error("pdf_parser: failed to parse file: %s", exc)
        return {
            "success": False,
            "raw_text": "",
            "pages": [],
            "page_count": 0,
            "acquirer": "unknown",
            "is_scanned": False,
            "char_count": 0,
            "error": str(exc),
        }
