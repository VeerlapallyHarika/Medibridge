"""Standalone unified evidence model for MediBridge.

Provides a common ``EvidenceItem`` representation for evidence retrieved from:
    - PubMed / NCBI E-utilities (``source_type="pubmed"``)
    - Serper external web search (``source_type="web_search"``)
    - Local Qdrant vector store (``source_type="qdrant"``)

Important evidence-quality notice:
    - Not every PubMed-indexed record is peer-reviewed (e.g., preprints,
      editorials, letters, or errata). PubMed adapter conversion therefore
      defaults ``peer_reviewed=None`` (unknown/unverified) rather than
      assuming ``True``.
    - Local Qdrant records default ``peer_reviewed=None`` and
      ``clinically_validated=False`` unless explicitly verified.
    - Serper web search results are always marked ``peer_reviewed=False`` and
      ``clinically_validated=False``.

Important privacy notice:
    Callers must submit de-identified biomedical research queries only and must
    never include patient-identifiable information (PHI) in evidence-search
    inputs or evidence metadata.

This module uses lazy imports for source adapters to avoid circular imports,
requires no extra dependencies, and is not yet integrated into the five-agent
workflow or HTTP server.
"""

from collections.abc import Sequence
import copy
from dataclasses import dataclass, field
from datetime import datetime, timezone
import hashlib
import re
from typing import Any

VALID_SOURCE_TYPES: frozenset[str] = frozenset({"pubmed", "web_search", "qdrant"})
_PMID_PATTERN = re.compile(r"^[1-9]\d{0,15}$")


class EvidenceError(Exception):
    """Raised when evidence item validation or adapter conversion fails safely."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def _normalize_optional_str(value: Any, field_name: str) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise EvidenceError(
            "invalid_field",
            f"{field_name} must be a string or None.",
        )
    cleaned = value.strip()
    return cleaned or None


def _normalize_required_str(value: Any, field_name: str, code: str = "invalid_field") -> str:
    if not isinstance(value, str) or not value.strip():
        raise EvidenceError(
            code,
            f"{field_name} must be a non-empty string.",
        )
    return value.strip()


def _normalize_authors(authors: Any) -> tuple[str, ...]:
    if authors is None:
        return ()
    if isinstance(authors, (str, bytes, bytearray)) or not isinstance(
        authors, Sequence
    ):
        raise EvidenceError(
            "invalid_field",
            "authors must be a sequence of strings.",
        )
    cleaned: list[str] = []
    for author in authors:
        if not isinstance(author, str):
            raise EvidenceError(
                "invalid_field",
                "Each author entry must be a string.",
            )
        stripped = author.strip()
        if stripped:
            cleaned.append(stripped)
    return tuple(cleaned)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _make_evidence_id(source_type: str, *parts: str) -> str:
    canonical = "\x1f".join([source_type, *parts])
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:24]
    return f"ev-{digest}"


@dataclass(frozen=True)
class EvidenceItem:
    """Unified, provenance-preserving representation of a biomedical evidence item."""

    evidence_id: str
    title: str
    content: str
    source_name: str
    source_type: str
    url: str | None = None
    doi: str | None = None
    pmid: str | None = None
    authors: tuple[str, ...] = ()
    publication_date: str | None = None
    journal: str | None = None
    peer_reviewed: bool | None = None
    clinically_validated: bool = False
    retrieved_at: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    def __post_init__(self) -> None:
        evidence_id = _normalize_required_str(self.evidence_id, "evidence_id")
        object.__setattr__(self, "evidence_id", evidence_id)

        source_name = _normalize_required_str(
            self.source_name,
            "source_name",
            code="missing_source",
        )
        object.__setattr__(self, "source_name", source_name)

        if not isinstance(self.source_type, str) or not self.source_type.strip():
            raise EvidenceError(
                "missing_source",
                "source_type must be provided.",
            )
        normalized_source_type = self.source_type.strip().lower()
        if normalized_source_type not in VALID_SOURCE_TYPES:
            raise EvidenceError(
                "invalid_source_type",
                "source_type must be 'pubmed', 'web_search', or 'qdrant'.",
            )
        object.__setattr__(self, "source_type", normalized_source_type)

        if not isinstance(self.title, str):
            raise EvidenceError("invalid_field", "title must be a string.")
        if not isinstance(self.content, str):
            raise EvidenceError("invalid_field", "content must be a string.")
        cleaned_title = self.title.strip()
        cleaned_content = self.content.strip()
        if not cleaned_title and not cleaned_content:
            raise EvidenceError(
                "empty_evidence",
                "Evidence item must include a non-empty title or content.",
            )
        object.__setattr__(self, "title", cleaned_title)
        object.__setattr__(self, "content", cleaned_content)

        url = _normalize_optional_str(self.url, "url")
        doi = _normalize_optional_str(self.doi, "doi")
        pmid = _normalize_optional_str(self.pmid, "pmid")
        if pmid is not None and not _PMID_PATTERN.match(pmid):
            raise EvidenceError(
                "invalid_pmid",
                "pmid must be a positive numeric identifier.",
            )
        publication_date = _normalize_optional_str(
            self.publication_date,
            "publication_date",
        )
        journal = _normalize_optional_str(self.journal, "journal")
        retrieved_at = _normalize_optional_str(self.retrieved_at, "retrieved_at")

        object.__setattr__(self, "url", url)
        object.__setattr__(self, "doi", doi)
        object.__setattr__(self, "pmid", pmid)
        object.__setattr__(self, "publication_date", publication_date)
        object.__setattr__(self, "journal", journal)
        object.__setattr__(self, "retrieved_at", retrieved_at)

        object.__setattr__(self, "authors", _normalize_authors(self.authors))

        if self.peer_reviewed is not None and not isinstance(self.peer_reviewed, bool):
            raise EvidenceError(
                "invalid_field",
                "peer_reviewed must be a boolean or None.",
            )
        if not isinstance(self.clinically_validated, bool):
            raise EvidenceError(
                "invalid_field",
                "clinically_validated must be a boolean.",
            )
        if normalized_source_type == "web_search" and self.clinically_validated:
            raise EvidenceError(
                "invalid_validation_status",
                "Web search results cannot be marked as clinically validated.",
            )

        if not isinstance(self.metadata, dict):
            raise EvidenceError(
                "invalid_metadata",
                "metadata must be a dictionary.",
            )
        object.__setattr__(self, "metadata", copy.deepcopy(self.metadata))

    def to_dict(self) -> dict[str, Any]:
        """Serialize this EvidenceItem with consistent optional-value handling."""
        return {
            "evidence_id": self.evidence_id,
            "title": self.title,
            "content": self.content,
            "source_name": self.source_name,
            "source_type": self.source_type,
            "url": self.url,
            "doi": self.doi,
            "pmid": self.pmid,
            "authors": list(self.authors),
            "publication_date": self.publication_date,
            "journal": self.journal,
            "peer_reviewed": self.peer_reviewed,
            "clinically_validated": self.clinically_validated,
            "retrieved_at": self.retrieved_at,
            "metadata": copy.deepcopy(self.metadata),
        }


def from_pubmed_article(
    article: Any,
    *,
    retrieved_at: str | None = None,
    peer_reviewed: bool | None = None,
    clinically_validated: bool = False,
) -> EvidenceItem:
    """Convert a ``pubmed_client.PubMedArticle`` into a unified ``EvidenceItem``.

    Does not assume that every PubMed-indexed record is peer-reviewed
    (``peer_reviewed`` defaults to ``None``).
    """
    from .pubmed_client import PubMedArticle

    if not isinstance(article, PubMedArticle):
        raise EvidenceError(
            "invalid_input",
            "Expected a PubMedArticle instance.",
        )

    pmid = _normalize_required_str(article.pmid, "pmid", code="invalid_pmid")
    if not _PMID_PATTERN.match(pmid):
        raise EvidenceError(
            "invalid_pmid",
            "pmid must be a positive numeric identifier.",
        )

    raw_meta = article.metadata if isinstance(article.metadata, dict) else {}
    metadata = copy.deepcopy(raw_meta)
    metadata["source"] = "pubmed"
    metadata["source_type"] = "pubmed"
    if article.abstract_sections:
        metadata["abstract_sections"] = [
            section.to_dict() for section in article.abstract_sections
        ]

    timestamp = _utc_now_iso() if retrieved_at is None else retrieved_at
    evidence_id = _make_evidence_id("pubmed", pmid)

    return EvidenceItem(
        evidence_id=evidence_id,
        title=article.title if isinstance(article.title, str) else "",
        content=article.abstract if isinstance(article.abstract, str) else "",
        source_name="pubmed",
        source_type="pubmed",
        url=article.source_url,
        doi=article.doi,
        pmid=pmid,
        authors=article.authors,
        publication_date=article.publication_date or None,
        journal=article.journal or None,
        peer_reviewed=peer_reviewed,
        clinically_validated=clinically_validated,
        retrieved_at=timestamp,
        metadata=metadata,
    )


def from_serper_item(
    item: Any,
    *,
    retrieved_at: str | None = None,
) -> EvidenceItem:
    """Convert a ``serper_client.SerperSearchItem`` into a unified ``EvidenceItem``.

    External web search results are always marked ``peer_reviewed=False`` and
    ``clinically_validated=False``.
    """
    from .serper_client import SerperSearchItem

    if not isinstance(item, SerperSearchItem):
        raise EvidenceError(
            "invalid_input",
            "Expected a SerperSearchItem instance.",
        )

    title = item.title if isinstance(item.title, str) else ""
    snippet = item.snippet if isinstance(item.snippet, str) else ""
    url = _normalize_optional_str(item.url, "url")
    domain = _normalize_optional_str(item.domain, "domain")
    source_name = domain or "serper"

    raw_meta = item.metadata if isinstance(item.metadata, dict) else {}
    metadata = copy.deepcopy(raw_meta)
    metadata["source"] = "serper"
    metadata["source_type"] = "web_search"
    metadata["peer_reviewed"] = False
    metadata["clinically_validated"] = False
    if isinstance(item.position, int) and not isinstance(item.position, bool):
        metadata["position"] = item.position

    published_date = metadata.get("published_date")
    if not isinstance(published_date, str) or not published_date.strip():
        published_date = None

    timestamp = _utc_now_iso() if retrieved_at is None else retrieved_at
    evidence_id = _make_evidence_id(
        "web_search",
        url or title,
        snippet,
    )

    return EvidenceItem(
        evidence_id=evidence_id,
        title=title,
        content=snippet,
        source_name=source_name,
        source_type="web_search",
        url=url,
        doi=None,
        pmid=None,
        authors=(),
        publication_date=published_date,
        journal=None,
        peer_reviewed=False,
        clinically_validated=False,
        retrieved_at=timestamp,
        metadata=metadata,
    )
