"""Biomedical PDF document ingestion using PyMuPDF and LangChain text splitters."""

from collections.abc import Sequence
import copy
from dataclasses import dataclass, field
import hashlib
from pathlib import Path
import re
from typing import Any

import pymupdf
from langchain_text_splitters import RecursiveCharacterTextSplitter

DEFAULT_CHUNK_SIZE = 1000
DEFAULT_CHUNK_OVERLAP = 150
DEFAULT_SEPARATORS: tuple[str, ...] = ("\n\n", "\n", ". ", " ", "")

_STANDARD_PDF_METADATA_KEYS: tuple[str, ...] = (
    "title",
    "author",
    "subject",
    "keywords",
    "creator",
    "producer",
    "creationDate",
    "modDate",
)

# Replace only standard typographic ligatures. Avoid NFKC normalization so
# biomedical symbols such as µ, ±, ≥, ≤, ×, °, ², and Greek letters remain intact.
_LIGATURE_MAP = str.maketrans(
    {
        "\ufb01": "fi",
        "\ufb02": "fl",
        "\ufb00": "ff",
        "\ufb03": "ffi",
        "\ufb04": "ffl",
    }
)

_ZERO_WIDTH_CHARS = re.compile(r"[\u200b\u200c\u200d\ufeff]")
_SOFT_HYPHEN_BREAK = re.compile(r"\u00ad[ \t]*\n[ \t]*")
_CONTROL_CHARS = re.compile(r"[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]")
_HORIZONTAL_WHITESPACE = re.compile(r"[ \t]+")
_EXCESS_NEWLINES = re.compile(r"\n{3,}")


class DocumentIngestionError(Exception):
    """Raised when a PDF document cannot be opened or read safely."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class IngestionConfig:
    """Configuration for PDF text extraction and recursive chunking."""

    chunk_size: int = DEFAULT_CHUNK_SIZE
    chunk_overlap: int = DEFAULT_CHUNK_OVERLAP
    separators: tuple[str, ...] = DEFAULT_SEPARATORS

    def __post_init__(self) -> None:
        if isinstance(self.chunk_size, bool) or not isinstance(self.chunk_size, int):
            raise ValueError("chunk_size must be an integer")
        if isinstance(self.chunk_overlap, bool) or not isinstance(
            self.chunk_overlap, int
        ):
            raise ValueError("chunk_overlap must be an integer")
        if self.chunk_size <= 0:
            raise ValueError("chunk_size must be greater than 0")
        if self.chunk_overlap < 0:
            raise ValueError("chunk_overlap must be greater than or equal to 0")
        if self.chunk_overlap >= self.chunk_size:
            raise ValueError("chunk_overlap must be smaller than chunk_size")
        if isinstance(self.separators, (str, bytes, bytearray)) or not isinstance(
            self.separators, Sequence
        ):
            raise ValueError("separators must be a sequence of strings")
        if not self.separators:
            raise ValueError("separators must not be empty")
        if not all(isinstance(sep, str) for sep in self.separators):
            raise ValueError("all separators must be strings")
        if not any(sep != "" for sep in self.separators):
            raise ValueError(
                "separators must contain at least one non-empty separator"
            )
        object.__setattr__(self, "separators", tuple(self.separators))


@dataclass(frozen=True)
class DocumentChunk:
    """Structured biomedical text chunk with stable ID and citation metadata."""

    chunk_id: str
    text: str
    document_name: str
    page_number: int
    chunk_index: int
    page_chunk_index: int
    source: str
    total_pages: int
    char_count: int
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "chunk_id": self.chunk_id,
            "text": self.text,
            "document_name": self.document_name,
            "page_number": self.page_number,
            "chunk_index": self.chunk_index,
            "page_chunk_index": self.page_chunk_index,
            "source": self.source,
            "total_pages": self.total_pages,
            "char_count": self.char_count,
            "metadata": copy.deepcopy(self.metadata),
        }


@dataclass(frozen=True)
class IngestionResult:
    """Outcome of ingesting a single PDF document."""

    document_name: str
    source: str
    total_pages: int
    extracted_pages: int
    empty_pages: tuple[int, ...]
    scanned_pages: tuple[int, ...]
    chunks: tuple[DocumentChunk, ...]
    status: str
    warnings: tuple[str, ...]
    document_metadata: dict[str, str] = field(default_factory=dict)
    ocr_performed: bool = False


def clean_extracted_text(text: str) -> str:
    """Conservatively normalize extracted PDF text while preserving medical content.

    Removes null bytes, non-printable control characters, zero-width characters,
    soft line-break hyphens, redundant horizontal whitespace, and excessive blank
    lines. Converts only standard typographic ligatures (fi/fl/ff/ffi/ffl).
    Preserves numbers, dosages, units, comparisons, negation words, punctuation,
    normal hyphens, superscripts, Greek letters, and chemical/clinical notation.
    """
    if not text:
        return ""

    cleaned = text.replace("\r\n", "\n").replace("\r", "\n")
    cleaned = cleaned.replace("\x00", "")
    cleaned = _ZERO_WIDTH_CHARS.sub("", cleaned)
    cleaned = cleaned.replace("\u00a0", " ")
    cleaned = _SOFT_HYPHEN_BREAK.sub("", cleaned).replace("\u00ad", "")
    cleaned = cleaned.translate(_LIGATURE_MAP)
    cleaned = _CONTROL_CHARS.sub("", cleaned)

    normalized_lines = [
        _HORIZONTAL_WHITESPACE.sub(" ", line).strip()
        for line in cleaned.split("\n")
    ]
    cleaned = "\n".join(normalized_lines)
    cleaned = _EXCESS_NEWLINES.sub("\n\n", cleaned)
    return cleaned.strip()


def chunk_text(text: str, config: IngestionConfig | None = None) -> list[str]:
    """Split text using LangChain RecursiveCharacterTextSplitter."""
    effective_config = config or IngestionConfig()
    if not text or not text.strip():
        return []

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=effective_config.chunk_size,
        chunk_overlap=effective_config.chunk_overlap,
        separators=list(effective_config.separators),
        length_function=len,
    )
    return [chunk for chunk in (c.strip() for c in splitter.split_text(text)) if chunk]


def _build_chunk_id(
    document_name: str,
    source: str,
    page_number: int,
    page_chunk_index: int,
    text: str,
) -> str:
    # Pure digest avoids embedding filenames or extracted clinical text in IDs.
    canonical = "\x1f".join(
        [document_name, source, str(page_number), str(page_chunk_index), text]
    )
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:24]
    return f"mb-{digest}"


def _extract_document_metadata(doc: pymupdf.Document) -> dict[str, str]:
    raw_metadata = doc.metadata or {}
    extracted: dict[str, str] = {}
    for key in _STANDARD_PDF_METADATA_KEYS:
        value = raw_metadata.get(key)
        if isinstance(value, str):
            stripped = value.strip()
            if stripped:
                extracted[key] = stripped
    return extracted


def _empty_result(
    document_name: str,
    source: str,
    warning: str,
) -> IngestionResult:
    return IngestionResult(
        document_name=document_name,
        source=source,
        total_pages=0,
        extracted_pages=0,
        empty_pages=(),
        scanned_pages=(),
        chunks=(),
        status="empty",
        warnings=(warning,),
        document_metadata={},
        ocr_performed=False,
    )


def _copy_source_metadata(
    source_metadata: dict[str, Any] | None,
) -> dict[str, Any]:
    if source_metadata is None:
        return {}
    if not isinstance(source_metadata, dict):
        raise DocumentIngestionError(
            "invalid_metadata",
            "source_metadata must be a dictionary.",
        )
    return copy.deepcopy(source_metadata)


def _ingest_open_document(
    doc: pymupdf.Document,
    *,
    document_name: str,
    source: str,
    config: IngestionConfig,
    source_metadata: dict[str, Any] | None,
) -> IngestionResult:
    if not doc.is_pdf:
        raise DocumentIngestionError(
            "unsupported_format",
            "Document is not a valid PDF.",
        )

    if doc.needs_pass:
        raise DocumentIngestionError(
            "encrypted_pdf",
            "PDF document is password-protected and cannot be read.",
        )

    total_pages = doc.page_count
    if total_pages == 0:
        return _empty_result(
            document_name=document_name,
            source=source,
            warning="PDF document contains no pages.",
        )

    document_metadata = _extract_document_metadata(doc)
    extra_metadata = _copy_source_metadata(source_metadata)

    chunks: list[DocumentChunk] = []
    empty_pages: list[int] = []
    scanned_pages: list[int] = []
    extracted_pages = 0
    chunk_index = 0

    for page_number, page in enumerate(doc, start=1):
        try:
            raw_text = page.get_text("text")
            image_count = len(page.get_images(full=False))
        except (RuntimeError, ValueError) as exc:
            raise DocumentIngestionError(
                "unreadable_pdf",
                f"Failed to read content from page {page_number}.",
            ) from exc

        cleaned_text = clean_extracted_text(raw_text)
        if not cleaned_text:
            if image_count > 0:
                scanned_pages.append(page_number)
            else:
                empty_pages.append(page_number)
            continue

        page_chunks = chunk_text(cleaned_text, config=config)
        if not page_chunks:
            empty_pages.append(page_number)
            continue

        extracted_pages += 1
        for page_chunk_index, chunk_str in enumerate(page_chunks):
            chunk_id = _build_chunk_id(
                document_name=document_name,
                source=source,
                page_number=page_number,
                page_chunk_index=page_chunk_index,
                text=chunk_str,
            )
            char_count = len(chunk_str)
            metadata: dict[str, Any] = {
                "chunk_id": chunk_id,
                "document_name": document_name,
                "page_number": page_number,
                "source": source,
                "total_pages": total_pages,
                "chunk_index": chunk_index,
                "page_chunk_index": page_chunk_index,
                "char_count": char_count,
                "ocr_performed": False,
            }
            if document_metadata:
                metadata["document_metadata"] = dict(document_metadata)
            if extra_metadata:
                metadata["source_metadata"] = copy.deepcopy(extra_metadata)

            chunks.append(
                DocumentChunk(
                    chunk_id=chunk_id,
                    text=chunk_str,
                    document_name=document_name,
                    page_number=page_number,
                    chunk_index=chunk_index,
                    page_chunk_index=page_chunk_index,
                    source=source,
                    total_pages=total_pages,
                    char_count=char_count,
                    metadata=metadata,
                )
            )
            chunk_index += 1

    warnings: list[str] = []
    if scanned_pages:
        pages_label = ", ".join(str(p) for p in scanned_pages)
        warnings.append(
            f"Image-only (likely scanned) content detected on page(s) {pages_label} "
            "without extractable text. OCR is not implemented."
        )
    if empty_pages:
        pages_label = ", ".join(str(p) for p in empty_pages)
        warnings.append(
            f"No extractable text found on page(s) {pages_label}."
        )

    if extracted_pages == 0:
        if scanned_pages:
            status = "scanned_no_ocr"
        else:
            status = "empty"
            if not warnings:
                warnings.append("PDF document contains no extractable text.")
    elif scanned_pages or empty_pages:
        status = "partial"
    else:
        status = "ok"

    return IngestionResult(
        document_name=document_name,
        source=source,
        total_pages=total_pages,
        extracted_pages=extracted_pages,
        empty_pages=tuple(empty_pages),
        scanned_pages=tuple(scanned_pages),
        chunks=tuple(chunks),
        status=status,
        warnings=tuple(warnings),
        document_metadata=document_metadata,
        ocr_performed=False,
    )


def ingest_pdf(
    file_path: str | Path,
    *,
    config: IngestionConfig | None = None,
    source: str | None = None,
    source_metadata: dict[str, Any] | None = None,
) -> IngestionResult:
    """Extract, clean, and chunk text from a biomedical PDF file on disk."""
    if not isinstance(file_path, (str, Path)):
        raise DocumentIngestionError(
            "invalid_path",
            "PDF file path must be a string or Path.",
        )
    if isinstance(file_path, str) and not file_path.strip():
        raise DocumentIngestionError(
            "invalid_path",
            "PDF file path must not be empty.",
        )
    if "\x00" in str(file_path):
        raise DocumentIngestionError(
            "invalid_path",
            "PDF file path contains invalid characters.",
        )

    try:
        path = Path(file_path)
        exists = path.exists()
        is_file = path.is_file() if exists else False
    except (TypeError, ValueError, OSError) as exc:
        raise DocumentIngestionError(
            "invalid_path",
            "PDF file path is invalid or cannot be accessed.",
        ) from exc

    if not exists:
        raise DocumentIngestionError(
            "file_not_found",
            "PDF file was not found.",
        )
    if not is_file:
        raise DocumentIngestionError(
            "invalid_path",
            "Document path is not a file.",
        )

    document_name = path.name
    effective_source = source.strip() if isinstance(source, str) and source.strip() else document_name
    effective_config = config or IngestionConfig()
    copied_source_metadata = _copy_source_metadata(source_metadata)

    try:
        file_size = path.stat().st_size
    except OSError as exc:
        raise DocumentIngestionError(
            "io_error",
            "PDF file could not be accessed.",
        ) from exc

    if file_size == 0:
        return _empty_result(
            document_name=document_name,
            source=effective_source,
            warning="PDF file is empty (0 bytes) and contains no extractable text.",
        )

    try:
        with pymupdf.open(str(path)) as doc:
            return _ingest_open_document(
                doc,
                document_name=document_name,
                source=effective_source,
                config=effective_config,
                source_metadata=copied_source_metadata,
            )
    except DocumentIngestionError:
        raise
    except pymupdf.EmptyFileError:
        return _empty_result(
            document_name=document_name,
            source=effective_source,
            warning="PDF file is empty and contains no extractable text.",
        )
    except (pymupdf.FileDataError, RuntimeError, ValueError) as exc:
        raise DocumentIngestionError(
            "unreadable_pdf",
            "PDF file is unreadable or corrupted.",
        ) from exc
    except OSError as exc:
        raise DocumentIngestionError(
            "io_error",
            "PDF file could not be read.",
        ) from exc


def ingest_pdf_bytes(
    data: bytes,
    *,
    document_name: str,
    config: IngestionConfig | None = None,
    source: str | None = None,
    source_metadata: dict[str, Any] | None = None,
) -> IngestionResult:
    """Extract, clean, and chunk text from in-memory biomedical PDF bytes."""
    if not isinstance(data, (bytes, bytearray)):
        raise DocumentIngestionError(
            "invalid_input",
            "PDF input must be bytes.",
        )
    if not isinstance(document_name, str) or not document_name.strip():
        raise DocumentIngestionError(
            "invalid_document_name",
            "document_name must not be empty.",
        )

    sanitized_name = Path(document_name.strip()).name
    if not sanitized_name:
        raise DocumentIngestionError(
            "invalid_document_name",
            "document_name must include a valid file name.",
        )

    effective_source = source.strip() if isinstance(source, str) and source.strip() else sanitized_name
    effective_config = config or IngestionConfig()
    copied_source_metadata = _copy_source_metadata(source_metadata)

    if len(data) == 0:
        return _empty_result(
            document_name=sanitized_name,
            source=effective_source,
            warning="PDF input is empty (0 bytes) and contains no extractable text.",
        )

    try:
        with pymupdf.open(stream=bytes(data), filetype="pdf") as doc:
            return _ingest_open_document(
                doc,
                document_name=sanitized_name,
                source=effective_source,
                config=effective_config,
                source_metadata=copied_source_metadata,
            )
    except DocumentIngestionError:
        raise
    except pymupdf.EmptyFileError:
        return _empty_result(
            document_name=sanitized_name,
            source=effective_source,
            warning="PDF input is empty and contains no extractable text.",
        )
    except (pymupdf.FileDataError, RuntimeError, ValueError) as exc:
        raise DocumentIngestionError(
            "unreadable_pdf",
            "PDF data is unreadable or corrupted.",
        ) from exc
