"""Secure document validation and in-memory text extraction (.md, .txt, .pdf)."""

from __future__ import annotations

import hashlib
import io
import re
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import PurePosixPath, PureWindowsPath
from typing import Literal

from fastapi import UploadFile, status
from pypdf import PdfReader
from pypdf.errors import PdfReadError, PdfStreamError

from app.core.config import Settings, get_settings
from app.core.exceptions import AppError

SupportedDocumentType = Literal["md", "txt", "pdf"]

ALLOWED_MIME_TYPES: dict[SupportedDocumentType, frozenset[str]] = {
    "md": frozenset({"text/markdown", "text/x-markdown", "text/plain"}),
    "txt": frozenset({"text/plain"}),
    "pdf": frozenset({"application/pdf", "application/x-pdf"}),
}

BINARY_SIGNATURES: tuple[bytes, ...] = (
    b"%PDF-",
    b"\x89PNG\r\n\x1a\n",
    b"\xff\xd8\xff",
    b"GIF87a",
    b"GIF89a",
    b"PK\x03\x04",
    b"\x7fELF",
    b"MZ",
)

SAFE_FILENAME_CHAR_RE = re.compile(r"[^A-Za-z0-9._-]+")
MULTI_BLANK_LINES_RE = re.compile(r"\n{3,}")


@dataclass(frozen=True)
class ExtractedDocument:
    """In-memory extraction result and verifiable document provenance."""

    document_id: str
    original_filename: str
    document_type: SupportedDocumentType
    mime_type: str
    size_bytes: int
    document_sha256: str
    extracted_text: str
    extracted_chars: int
    truncated: bool
    page_count: int | None
    uploaded_at: datetime


def sanitize_uploaded_filename(raw_filename: str | None) -> str:
    """Normalize an untrusted uploaded filename and reject traversal or empty names."""
    if not raw_filename or "\x00" in raw_filename:
        raise AppError(
            message="Uploaded filename is missing or invalid.",
            code="invalid_document_filename",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    cleaned_raw = raw_filename.strip()
    # Extract basename cleanly across POSIX and Windows path separators.
    posix_base = PurePosixPath(cleaned_raw.replace("\\", "/")).name
    win_base = PureWindowsPath(posix_base).name
    if not win_base or win_base in {".", ".."}:
        raise AppError(
            message="Uploaded filename contains invalid path components.",
            code="invalid_document_filename",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    sanitized = SAFE_FILENAME_CHAR_RE.sub("_", win_base).lstrip(".")
    if not sanitized:
        raise AppError(
            message="Uploaded filename contains no valid characters.",
            code="invalid_document_filename",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    return sanitized[:160]


def _resolve_document_type(filename: str) -> SupportedDocumentType:
    suffix = PurePosixPath(filename.lower()).suffix
    if suffix == ".md":
        return "md"
    if suffix == ".txt":
        return "txt"
    if suffix == ".pdf":
        return "pdf"
    raise AppError(
        message="Unsupported file format. Only .md, .txt, and .pdf files are allowed.",
        code="unsupported_document_type",
        status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
    )


def _validate_mime_and_signature(
    *,
    doc_type: SupportedDocumentType,
    content_type: str | None,
    raw_bytes: bytes,
) -> str:
    normalized_mime = (content_type or "").split(";", 1)[0].strip().lower()
    if normalized_mime:
        if normalized_mime not in ALLOWED_MIME_TYPES[doc_type]:
            raise AppError(
                message=(
                    f"MIME type '{normalized_mime}' does not match '{doc_type}' document type."
                ),
                code="document_mime_mismatch",
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            )
    else:
        normalized_mime = (
            "application/pdf"
            if doc_type == "pdf"
            else ("text/markdown" if doc_type == "md" else "text/plain")
        )

    prefix_window = raw_bytes[:32].lstrip()
    if doc_type == "pdf":
        if not prefix_window.startswith(b"%PDF-"):
            raise AppError(
                message="File signature does not match a valid PDF header (%PDF-).",
                code="document_signature_mismatch",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
    else:
        if b"\x00" in raw_bytes[:8192] or any(
            prefix_window.startswith(sig) for sig in BINARY_SIGNATURES
        ):
            raise AppError(
                message=f"Binary or mismatched file signature rejected for .{doc_type} upload.",
                code="document_signature_mismatch",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

    return normalized_mime


def _normalize_text_structure(raw_text: str, *, max_chars: int) -> tuple[str, bool]:
    """Normalize line endings, compress excessive boilerplate repeats, and cap size."""
    normalized = raw_text.replace("\r\n", "\n").replace("\r", "\n")
    # Collapse excessive repetitive consecutive identical non-empty lines (>4 times)
    deduped_lines: list[str] = []
    last_line: str | None = None
    repeat_count = 0
    for line in normalized.split("\n"):
        stripped = line.rstrip()
        if stripped and stripped == last_line:
            repeat_count += 1
            if repeat_count >= 4:
                continue
        else:
            last_line = stripped
            repeat_count = 0
        deduped_lines.append(stripped)

    collapsed = MULTI_BLANK_LINES_RE.sub("\n\n", "\n".join(deduped_lines)).strip()
    if not collapsed:
        raise AppError(
            message="Uploaded document contains no readable text content.",
            code="empty_document",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    truncated = len(collapsed) > max_chars
    if truncated:
        collapsed = f"{collapsed[:max_chars].rstrip()}\n\n[Truncated at {max_chars} characters]"
    return collapsed, truncated


def _extract_pdf_text(
    raw_bytes: bytes,
    *,
    max_chars: int,
    max_pages: int,
) -> tuple[str, int, bool]:
    """Safely extract page-bounded text from an unencrypted PDF without running scripts."""
    try:
        reader = PdfReader(io.BytesIO(raw_bytes), strict=False)
    except (PdfReadError, PdfStreamError, ValueError, OSError, IndexError, KeyError) as exc:
        raise AppError(
            message=f"Malformed or corrupted PDF could not be parsed safely ({type(exc).__name__}).",
            code="corrupted_pdf",
            status_code=status.HTTP_400_BAD_REQUEST,
        ) from exc

    if reader.is_encrypted:
        raise AppError(
            message="Encrypted or password-protected PDFs are not supported. Decrypt the file before uploading.",
            code="encrypted_pdf",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    try:
        total_pages = len(reader.pages)
    except (PdfReadError, PdfStreamError, ValueError, OSError, IndexError, KeyError) as exc:
        raise AppError(
            message=f"Corrupted PDF page tree ({type(exc).__name__}).",
            code="corrupted_pdf",
            status_code=status.HTTP_400_BAD_REQUEST,
        ) from exc

    if total_pages == 0:
        raise AppError(
            message="Uploaded PDF has zero pages.",
            code="empty_document",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    page_sections: list[str] = []
    accumulated_chars = 0
    truncated = total_pages > max_pages
    pages_to_scan = min(total_pages, max_pages)

    for idx in range(pages_to_scan):
        try:
            page_text = reader.pages[idx].extract_text() or ""
        except (PdfReadError, PdfStreamError, ValueError, OSError, IndexError, KeyError) as exc:
            raise AppError(
                message=f"Corrupted PDF content on page {idx + 1} ({type(exc).__name__}).",
                code="corrupted_pdf",
                status_code=status.HTTP_400_BAD_REQUEST,
            ) from exc

        cleaned_page = MULTI_BLANK_LINES_RE.sub(
            "\n\n",
            page_text.replace("\r\n", "\n").replace("\r", "\n"),
        ).strip()
        if not cleaned_page:
            continue

        block = f"--- Page {idx + 1} ---\n{cleaned_page}"
        remaining = max_chars - accumulated_chars
        if remaining <= 0:
            truncated = True
            break
        if len(block) > remaining:
            page_sections.append(block[:remaining].rstrip())
            accumulated_chars += remaining
            truncated = True
            break

        page_sections.append(block)
        accumulated_chars += len(block) + 2

    combined = "\n\n".join(page_sections).strip()
    if not combined:
        raise AppError(
            message=(
                "No extractable text found in PDF. It appears to be image-only or scanned "
                "(OCR is disabled); export text/Markdown or run OCR locally before uploading."
            ),
            code="image_only_pdf",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    if truncated and f"[Truncated" not in combined:
        combined = f"{combined}\n\n[Truncated at {max_chars} characters / {max_pages} pages]"
    return combined, total_pages, truncated


async def extract_uploaded_document(
    upload_file: UploadFile,
    *,
    settings: Settings | None = None,
) -> ExtractedDocument:
    """Validate and extract sanitized plain text from .md, .txt, or .pdf UploadFile in memory."""
    cfg = settings or get_settings()
    safe_filename = sanitize_uploaded_filename(upload_file.filename)
    doc_type = _resolve_document_type(safe_filename)

    raw_bytes = await upload_file.read(cfg.document_upload_max_bytes + 1)
    if len(raw_bytes) == 0:
        raise AppError(
            message="Uploaded file is empty.",
            code="empty_document",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if len(raw_bytes) > cfg.document_upload_max_bytes:
        limit_mb = cfg.document_upload_max_bytes / (1024 * 1024)
        raise AppError(
            message=f"Uploaded file exceeds maximum allowed size of {limit_mb:.1f} MB.",
            code="document_too_large",
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
        )

    mime_type = _validate_mime_and_signature(
        doc_type=doc_type,
        content_type=upload_file.content_type,
        raw_bytes=raw_bytes,
    )
    document_sha256 = hashlib.sha256(raw_bytes).hexdigest()

    page_count: int | None = None
    if doc_type in {"md", "txt"}:
        try:
            decoded = raw_bytes.decode("utf-8").lstrip("\ufeff")
        except UnicodeDecodeError as exc:
            raise AppError(
                message="Uploaded text/Markdown file must be valid UTF-8 encoded text.",
                code="invalid_utf8_encoding",
                status_code=status.HTTP_400_BAD_REQUEST,
            ) from exc
        extracted_text, truncated = _normalize_text_structure(
            decoded, max_chars=cfg.document_extracted_max_chars
        )
    else:
        extracted_text, page_count, truncated = _extract_pdf_text(
            raw_bytes,
            max_chars=cfg.document_extracted_max_chars,
            max_pages=cfg.document_pdf_max_pages,
        )

    return ExtractedDocument(
        document_id=str(uuid.uuid4()),
        original_filename=safe_filename,
        document_type=doc_type,
        mime_type=mime_type,
        size_bytes=len(raw_bytes),
        document_sha256=document_sha256,
        extracted_text=extracted_text,
        extracted_chars=len(extracted_text),
        truncated=truncated,
        page_count=page_count,
        uploaded_at=datetime.now(timezone.utc),
    )
