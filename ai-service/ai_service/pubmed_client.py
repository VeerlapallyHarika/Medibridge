"""Standalone PubMed / NCBI Entrez (E-utilities) evidence retrieval client.

Important privacy notice:
    Callers MUST submit de-identified biomedical research queries only. Never
    send patient-identifiable information (names, DOBs, MRNs, contact details,
    or free-text clinical notes containing PHI) to PubMed or NCBI endpoints.

Official NCBI E-utilities endpoints used:
    - Search (ESearch): ``https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi``
    - Fetch (EFetch):   ``https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi``

Uses only the Python standard library (no additional dependencies).
Respects NCBI rate limits (3 req/s without API key; 10 req/s with API key),
uses explicit timeouts and bounded retries for transient errors and HTTP
429/5xx responses, and sanitizes errors so API keys and query text are never
exposed in logs or exception messages.

This module is standalone and is not yet wired into the five-agent workflow or
HTTP server.
"""

from collections.abc import Callable, Sequence
import copy
from dataclasses import dataclass, field
from datetime import date
import hashlib
import json
import os
import re
import socket
import threading
import time
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import xml.etree.ElementTree as ET

ESEARCH_URL = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"
EFETCH_URL = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi"
PUBMED_ARTICLE_URL_TEMPLATE = "https://pubmed.ncbi.nlm.nih.gov/{pmid}/"

DEFAULT_TOOL_NAME = "medibridge_research_ai"
DEFAULT_USER_AGENT = "MediBridge-Research-AI/1.0 (NCBI E-utilities client)"
DEFAULT_TIMEOUT_SECONDS = 15.0
DEFAULT_MAX_RETRIES = 3
DEFAULT_RETRY_BACKOFF_SECONDS = 0.5
DEFAULT_MAX_RETRY_AFTER_SECONDS = 10.0
DEFAULT_RETMAX = 20
DEFAULT_MAX_RETMAX = 100
DEFAULT_FETCH_BATCH_SIZE = 100
DEFAULT_MAX_FETCH_BATCH_SIZE = 200

RATE_LIMIT_NO_KEY_RPS = 3.0
RATE_LIMIT_WITH_KEY_RPS = 10.0

_PMID_PATTERN = re.compile(r"^[1-9]\d{0,15}$")
_DATE_PATTERN = re.compile(r"^(\d{4})(?:/(0[1-9]|1[0-2])(?:/(0[1-9]|[12]\d|3[01]))?)?$")
_VALID_SORTS = frozenset({"relevance", "pub_date", "date"})
_RETRYABLE_HTTP_STATUS = frozenset({429, 500, 502, 503, 504})
_MONTH_MAP = {
    "jan": "01",
    "feb": "02",
    "mar": "03",
    "apr": "04",
    "may": "05",
    "jun": "06",
    "jul": "07",
    "aug": "08",
    "sep": "09",
    "oct": "10",
    "nov": "11",
    "dec": "12",
}


class PubMedClientError(Exception):
    """Raised when PubMed validation, transport, or parsing fails safely."""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        status_code: int | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code


@dataclass(frozen=True)
class PubMedConfig:
    """Explicit configuration for NCBI E-utilities requests."""

    email: str | None = None
    api_key: str | None = field(default=None, repr=False)
    tool: str = DEFAULT_TOOL_NAME
    user_agent: str = DEFAULT_USER_AGENT
    timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS
    max_retries: int = DEFAULT_MAX_RETRIES
    retry_backoff_seconds: float = DEFAULT_RETRY_BACKOFF_SECONDS
    default_retmax: int = DEFAULT_RETMAX
    max_retmax: int = DEFAULT_MAX_RETMAX
    fetch_batch_size: int = DEFAULT_FETCH_BATCH_SIZE
    requests_per_second: float | None = None

    def __post_init__(self) -> None:
        if self.email is not None:
            if not isinstance(self.email, str):
                raise ValueError("email must be a string or None")
            cleaned_email = self.email.strip()
            object.__setattr__(self, "email", cleaned_email or None)

        if self.api_key is not None:
            if not isinstance(self.api_key, str):
                raise ValueError("api_key must be a string or None")
            cleaned_key = self.api_key.strip()
            object.__setattr__(self, "api_key", cleaned_key or None)

        if not isinstance(self.tool, str) or not self.tool.strip():
            raise ValueError("tool must be a non-empty string")
        object.__setattr__(self, "tool", self.tool.strip())

        if not isinstance(self.user_agent, str) or not self.user_agent.strip():
            raise ValueError("user_agent must be a non-empty string")
        object.__setattr__(self, "user_agent", self.user_agent.strip())

        if (
            isinstance(self.timeout_seconds, bool)
            or not isinstance(self.timeout_seconds, (int, float))
            or self.timeout_seconds <= 0
        ):
            raise ValueError("timeout_seconds must be a positive number")
        object.__setattr__(self, "timeout_seconds", float(self.timeout_seconds))

        if (
            isinstance(self.max_retries, bool)
            or not isinstance(self.max_retries, int)
            or self.max_retries < 0
        ):
            raise ValueError("max_retries must be a non-negative integer")

        if (
            isinstance(self.retry_backoff_seconds, bool)
            or not isinstance(self.retry_backoff_seconds, (int, float))
            or self.retry_backoff_seconds <= 0
        ):
            raise ValueError("retry_backoff_seconds must be a positive number")
        object.__setattr__(
            self, "retry_backoff_seconds", float(self.retry_backoff_seconds)
        )

        if (
            isinstance(self.max_retmax, bool)
            or not isinstance(self.max_retmax, int)
            or self.max_retmax <= 0
        ):
            raise ValueError("max_retmax must be a positive integer")

        if (
            isinstance(self.default_retmax, bool)
            or not isinstance(self.default_retmax, int)
            or self.default_retmax <= 0
            or self.default_retmax > self.max_retmax
        ):
            raise ValueError("default_retmax must be between 1 and max_retmax")

        if (
            isinstance(self.fetch_batch_size, bool)
            or not isinstance(self.fetch_batch_size, int)
            or self.fetch_batch_size <= 0
            or self.fetch_batch_size > DEFAULT_MAX_FETCH_BATCH_SIZE
        ):
            raise ValueError(
                f"fetch_batch_size must be between 1 and {DEFAULT_MAX_FETCH_BATCH_SIZE}"
            )

        max_allowed_rps = (
            RATE_LIMIT_WITH_KEY_RPS if self.api_key else RATE_LIMIT_NO_KEY_RPS
        )
        if self.requests_per_second is None:
            object.__setattr__(self, "requests_per_second", max_allowed_rps)
        else:
            if (
                isinstance(self.requests_per_second, bool)
                or not isinstance(self.requests_per_second, (int, float))
                or self.requests_per_second <= 0
            ):
                raise ValueError("requests_per_second must be a positive number")
            if float(self.requests_per_second) > max_allowed_rps:
                raise ValueError(
                    f"requests_per_second cannot exceed NCBI limit ({max_allowed_rps} req/s)"
                )
            object.__setattr__(
                self, "requests_per_second", float(self.requests_per_second)
            )


def get_pubmed_config() -> PubMedConfig:
    """Build PubMedConfig from optional NCBI_EMAIL and NCBI_API_KEY env vars."""
    email = os.getenv("NCBI_EMAIL", "").strip() or None
    api_key = os.getenv("NCBI_API_KEY", "").strip() or None
    user_agent = (
        f"{DEFAULT_USER_AGENT} (contact: {email})"
        if email
        else DEFAULT_USER_AGENT
    )
    return PubMedConfig(
        email=email,
        api_key=api_key,
        user_agent=user_agent,
    )


@dataclass(frozen=True)
class AbstractSection:
    """Single section of a plain or structured PubMed abstract."""

    label: str
    text: str
    nlm_category: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "label": self.label,
            "text": self.text,
            "nlm_category": self.nlm_category,
        }


@dataclass(frozen=True)
class PubMedSearchResult:
    """Structured result returned by PubMed ESearch."""

    pmids: tuple[str, ...]
    total_count: int
    retstart: int
    retmax: int
    metadata: dict[str, Any] = field(default_factory=dict)

    @property
    def has_more(self) -> bool:
        return self.retstart + len(self.pmids) < self.total_count

    @property
    def next_retstart(self) -> int | None:
        if not self.has_more:
            return None
        return self.retstart + len(self.pmids)

    def to_dict(self) -> dict[str, Any]:
        return {
            "pmids": list(self.pmids),
            "total_count": self.total_count,
            "retstart": self.retstart,
            "retmax": self.retmax,
            "has_more": self.has_more,
            "next_retstart": self.next_retstart,
            "metadata": copy.deepcopy(self.metadata),
        }


@dataclass(frozen=True)
class PubMedArticle:
    """Structured PubMed article with metadata separated from abstract text."""

    pmid: str
    title: str
    abstract: str
    abstract_sections: tuple[AbstractSection, ...]
    authors: tuple[str, ...]
    journal: str
    publication_date: str
    doi: str | None
    metadata: dict[str, Any] = field(default_factory=dict)

    @property
    def source_url(self) -> str:
        return PUBMED_ARTICLE_URL_TEMPLATE.format(pmid=self.pmid)

    @property
    def has_abstract(self) -> bool:
        return bool(self.abstract.strip())

    def to_dict(self) -> dict[str, Any]:
        return {
            "pmid": self.pmid,
            "title": self.title,
            "abstract": self.abstract,
            "abstract_sections": [s.to_dict() for s in self.abstract_sections],
            "authors": list(self.authors),
            "journal": self.journal,
            "publication_date": self.publication_date,
            "doi": self.doi,
            "source_url": self.source_url,
            "has_abstract": self.has_abstract,
            "metadata": copy.deepcopy(self.metadata),
        }

    def to_document_chunk(self) -> Any:
        """Convert this article into an ingestion.DocumentChunk for embedding/indexing."""
        from .ingestion import DocumentChunk

        text_parts = [part for part in (self.title.strip(), self.abstract.strip()) if part]
        text = "\n\n".join(text_parts)
        if not text:
            raise PubMedClientError(
                "empty_article_text",
                "Cannot convert PubMed article with empty title and abstract to a chunk.",
            )

        canonical = "\x1f".join(["pubmed", self.pmid, text])
        chunk_id = f"mb-{hashlib.sha256(canonical.encode('utf-8')).hexdigest()[:24]}"
        document_name = f"PMID_{self.pmid}"
        chunk_metadata: dict[str, Any] = {
            "chunk_id": chunk_id,
            "document_name": document_name,
            "page_number": 1,
            "source": "pubmed",
            "total_pages": 1,
            "chunk_index": 0,
            "page_chunk_index": 0,
            "char_count": len(text),
            "source_metadata": copy.deepcopy(self.metadata),
        }
        return DocumentChunk(
            chunk_id=chunk_id,
            text=text,
            document_name=document_name,
            page_number=1,
            chunk_index=0,
            page_chunk_index=0,
            source="pubmed",
            total_pages=1,
            char_count=len(text),
            metadata=chunk_metadata,
        )


def _collapse_text(element: ET.Element | None) -> str:
    if element is None:
        return ""
    raw = "".join(element.itertext())
    return re.sub(r"\s+", " ", raw).strip()


def _validate_query(query: Any) -> str:
    if not isinstance(query, str) or not query.strip():
        raise PubMedClientError(
            "invalid_query",
            "PubMed search query must be a non-empty string.",
        )
    return query.strip()


def _validate_date(value: Any, label: str) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str) or not value.strip():
        raise PubMedClientError(
            "invalid_date_filter",
            f"{label} must be a non-empty date string (YYYY, YYYY/MM, or YYYY/MM/DD).",
        )
    cleaned = value.strip()
    match = _DATE_PATTERN.match(cleaned)
    if not match:
        raise PubMedClientError(
            "invalid_date_filter",
            f"{label} must match YYYY, YYYY/MM, or YYYY/MM/DD format.",
        )

    year = int(match.group(1))
    month_str = match.group(2)
    day_str = match.group(3)
    if year < 1:
        raise PubMedClientError(
            "invalid_date_filter",
            f"{label} must specify a valid calendar date.",
        )
    if month_str is not None and day_str is not None:
        try:
            date(year, int(month_str), int(day_str))
        except ValueError as exc:
            raise PubMedClientError(
                "invalid_date_filter",
                f"{label} must specify a valid calendar date.",
            ) from exc
    return cleaned


def _validate_pmids(pmids: Sequence[str | int]) -> list[str]:
    if isinstance(pmids, (str, bytes, bytearray)) or not isinstance(pmids, Sequence):
        raise PubMedClientError(
            "invalid_pmid",
            "pmids must be a sequence of PubMed ID strings or integers.",
        )

    validated: list[str] = []
    seen: set[str] = set()
    for raw in pmids:
        if isinstance(raw, bool):
            raise PubMedClientError(
                "invalid_pmid",
                "PMID values must be positive numeric identifiers.",
            )
        if isinstance(raw, int):
            pmid = str(raw)
        elif isinstance(raw, str):
            pmid = raw.strip()
        else:
            raise PubMedClientError(
                "invalid_pmid",
                "PMID values must be strings or integers.",
            )
        if not _PMID_PATTERN.match(pmid):
            raise PubMedClientError(
                "invalid_pmid",
                "PMID values must be positive numeric identifiers.",
            )
        if pmid not in seen:
            seen.add(pmid)
            validated.append(pmid)
    return validated


def _extract_publication_date(article_elem: ET.Element) -> str:
    pub_date = article_elem.find("./Journal/JournalIssue/PubDate")
    if pub_date is not None:
        year = _collapse_text(pub_date.find("Year"))
        month_raw = _collapse_text(pub_date.find("Month"))
        day_raw = _collapse_text(pub_date.find("Day"))
        if year:
            month = _MONTH_MAP.get(month_raw[:3].lower(), month_raw)
            if month.isdigit() and len(month) == 1:
                month = f"0{month}"
            if month and day_raw:
                day = f"0{day_raw}" if day_raw.isdigit() and len(day_raw) == 1 else day_raw
                return f"{year}-{month}-{day}"
            if month:
                return f"{year}-{month}"
            return year
        medline_date = _collapse_text(pub_date.find("MedlineDate"))
        if medline_date:
            return medline_date

    article_date = article_elem.find("./ArticleDate")
    if article_date is not None:
        year = _collapse_text(article_date.find("Year"))
        month = _collapse_text(article_date.find("Month"))
        day = _collapse_text(article_date.find("Day"))
        if year and month and day:
            return f"{year}-{month.zfill(2)}-{day.zfill(2)}"
        if year and month:
            return f"{year}-{month.zfill(2)}"
        if year:
            return year

    return ""


def _extract_authors(article_elem: ET.Element) -> tuple[str, ...]:
    authors: list[str] = []
    for author_elem in article_elem.findall("./AuthorList/Author"):
        collective = _collapse_text(author_elem.find("CollectiveName"))
        if collective:
            authors.append(collective)
            continue
        fore_name = _collapse_text(author_elem.find("ForeName"))
        last_name = _collapse_text(author_elem.find("LastName"))
        initials = _collapse_text(author_elem.find("Initials"))
        if fore_name and last_name:
            authors.append(f"{fore_name} {last_name}")
        elif last_name and initials:
            authors.append(f"{last_name} {initials}")
        elif last_name:
            authors.append(last_name)
    return tuple(authors)


def _extract_doi(pubmed_article: ET.Element) -> str | None:
    for article_id in pubmed_article.findall("./PubmedData/ArticleIdList/ArticleId"):
        if article_id.attrib.get("IdType", "").lower() == "doi":
            value = _collapse_text(article_id)
            if value:
                return value
    for eloc in pubmed_article.findall("./MedlineCitation/Article/ELocationID"):
        if eloc.attrib.get("EIdType", "").lower() == "doi":
            value = _collapse_text(eloc)
            if value:
                return value
    return None


def _extract_abstract(
    article_elem: ET.Element,
) -> tuple[str, tuple[AbstractSection, ...]]:
    sections: list[AbstractSection] = []
    for abs_text in article_elem.findall("./Abstract/AbstractText"):
        text = _collapse_text(abs_text)
        if not text:
            continue
        label = abs_text.attrib.get("Label", "").strip()
        nlm_category = abs_text.attrib.get("NlmCategory", "").strip() or None
        sections.append(
            AbstractSection(
                label=label,
                text=text,
                nlm_category=nlm_category,
            )
        )

    if not sections:
        return "", ()

    formatted_parts = [
        f"{section.label}: {section.text}" if section.label else section.text
        for section in sections
    ]
    return "\n\n".join(formatted_parts), tuple(sections)


def _parse_articles_xml(xml_bytes: bytes) -> list[PubMedArticle]:
    if not xml_bytes or not xml_bytes.strip():
        raise PubMedClientError(
            "malformed_xml",
            "PubMed EFetch returned an empty XML response.",
        )

    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError as exc:
        raise PubMedClientError(
            "malformed_xml",
            "PubMed EFetch returned malformed XML.",
        ) from exc

    articles: list[PubMedArticle] = []
    for pubmed_article in root.findall(".//PubmedArticle"):
        pmid = _collapse_text(pubmed_article.find("./MedlineCitation/PMID"))
        if not pmid or not _PMID_PATTERN.match(pmid):
            continue

        article_elem = pubmed_article.find("./MedlineCitation/Article")
        if article_elem is None:
            continue

        title = _collapse_text(article_elem.find("ArticleTitle"))
        journal = _collapse_text(article_elem.find("./Journal/Title"))
        if not journal:
            journal = _collapse_text(
                pubmed_article.find("./MedlineCitation/MedlineJournalInfo/MedlineTA")
            )
        publication_date = _extract_publication_date(article_elem)
        authors = _extract_authors(article_elem)
        doi = _extract_doi(pubmed_article)
        abstract, sections = _extract_abstract(article_elem)
        is_structured = any(bool(section.label or section.nlm_category) for section in sections)

        metadata: dict[str, Any] = {
            "source": "pubmed",
            "pmid": pmid,
            "title": title,
            "authors": list(authors),
            "journal": journal,
            "publication_date": publication_date,
            "doi": doi,
            "url": PUBMED_ARTICLE_URL_TEMPLATE.format(pmid=pmid),
            "has_abstract": bool(abstract),
            "is_structured_abstract": is_structured,
            "section_labels": [s.label for s in sections if s.label],
        }

        articles.append(
            PubMedArticle(
                pmid=pmid,
                title=title,
                abstract=abstract,
                abstract_sections=sections,
                authors=authors,
                journal=journal,
                publication_date=publication_date,
                doi=doi,
                metadata=metadata,
            )
        )
    return articles


def _default_transport(
    url: str,
    headers: dict[str, str],
    timeout_seconds: float,
) -> tuple[int, dict[str, str], bytes]:
    request = Request(url, headers=headers, method="GET")
    try:
        with urlopen(request, timeout=timeout_seconds) as response:
            status = int(response.status)
            resp_headers = {k.lower(): v for k, v in response.headers.items()}
            body = response.read()
            return status, resp_headers, body
    except HTTPError as exc:
        resp_headers = (
            {k.lower(): v for k, v in exc.headers.items()} if exc.headers else {}
        )
        return int(exc.code), resp_headers, b""


def _parse_retry_after(headers: dict[str, str]) -> float | None:
    raw = headers.get("retry-after")
    if not raw:
        return None
    try:
        seconds = float(raw.strip())
    except ValueError:
        return None
    if seconds < 0:
        return None
    return min(seconds, DEFAULT_MAX_RETRY_AFTER_SECONDS)


class PubMedClient:
    """Rate-limited, retry-safe client for NCBI PubMed E-utilities.

    Callers must submit de-identified biomedical queries only; never include
    patient-identifiable information in search terms.
    """

    def __init__(
        self,
        config: PubMedConfig | None = None,
        *,
        transport: Callable[[str, dict[str, str], float], tuple[int, dict[str, str], bytes]] | None = None,
        sleep_fn: Callable[[float], None] = time.sleep,
        monotonic_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        self.config = config or get_pubmed_config()
        self._transport = transport or _default_transport
        self._sleep = sleep_fn
        self._monotonic = monotonic_fn
        self._rate_lock = threading.Lock()
        self._last_request_at: float | None = None

    def _wait_for_rate_limit(self) -> None:
        assert self.config.requests_per_second is not None
        min_interval = 1.0 / self.config.requests_per_second
        with self._rate_lock:
            now = self._monotonic()
            if self._last_request_at is not None:
                elapsed = now - self._last_request_at
                if elapsed < min_interval:
                    self._sleep(min_interval - elapsed)
                    now = self._monotonic()
            self._last_request_at = now

    def _build_base_params(self) -> dict[str, str]:
        params: dict[str, str] = {"tool": self.config.tool}
        if self.config.email:
            params["email"] = self.config.email
        if self.config.api_key:
            params["api_key"] = self.config.api_key
        return params

    def _get_with_retries(self, base_url: str, params: dict[str, str]) -> bytes:
        full_url = f"{base_url}?{urlencode(params)}"
        headers = {
            "User-Agent": self.config.user_agent,
            "Accept": "*/*",
        }

        max_attempts = self.config.max_retries + 1
        for attempt in range(max_attempts):
            self._wait_for_rate_limit()
            try:
                status, resp_headers, body = self._transport(
                    full_url,
                    headers,
                    self.config.timeout_seconds,
                )
            except (TimeoutError, socket.timeout) as exc:
                if attempt + 1 >= max_attempts:
                    raise PubMedClientError(
                        "timeout",
                        "NCBI E-utilities request timed out.",
                    ) from exc
                self._sleep(self.config.retry_backoff_seconds * (2**attempt))
                continue
            except (URLError, OSError) as exc:
                if attempt + 1 >= max_attempts:
                    raise PubMedClientError(
                        "network_error",
                        "Failed to communicate with NCBI E-utilities.",
                    ) from exc
                self._sleep(self.config.retry_backoff_seconds * (2**attempt))
                continue
            except PubMedClientError:
                raise
            except Exception as exc:
                raise PubMedClientError(
                    "network_error",
                    "Unexpected failure while contacting NCBI E-utilities.",
                ) from exc

            if 200 <= status < 300:
                return body

            if status in _RETRYABLE_HTTP_STATUS and attempt + 1 < max_attempts:
                retry_after = _parse_retry_after(resp_headers)
                delay = (
                    retry_after
                    if retry_after is not None
                    else self.config.retry_backoff_seconds * (2**attempt)
                )
                self._sleep(delay)
                continue

            if status == 429:
                raise PubMedClientError(
                    "rate_limited",
                    "NCBI E-utilities rate limit exceeded.",
                    status_code=status,
                )
            if 500 <= status < 600:
                raise PubMedClientError(
                    "server_error",
                    "NCBI E-utilities returned a server error.",
                    status_code=status,
                )
            raise PubMedClientError(
                "http_error",
                "NCBI E-utilities rejected the request.",
                status_code=status,
            )

        raise PubMedClientError(
            "network_error",
            "NCBI E-utilities request failed after retries.",
        )

    def search(
        self,
        query: str,
        *,
        retmax: int | None = None,
        retstart: int = 0,
        mindate: str | None = None,
        maxdate: str | None = None,
        sort: str | None = None,
    ) -> PubMedSearchResult:
        """Search PubMed for biomedical literature matching a de-identified query."""
        cleaned_query = _validate_query(query)

        effective_retmax = self.config.default_retmax if retmax is None else retmax
        if (
            isinstance(effective_retmax, bool)
            or not isinstance(effective_retmax, int)
            or effective_retmax <= 0
            or effective_retmax > self.config.max_retmax
        ):
            raise PubMedClientError(
                "invalid_pagination",
                f"retmax must be an integer between 1 and {self.config.max_retmax}.",
            )

        if (
            isinstance(retstart, bool)
            or not isinstance(retstart, int)
            or retstart < 0
        ):
            raise PubMedClientError(
                "invalid_pagination",
                "retstart must be a non-negative integer.",
            )

        cleaned_mindate = _validate_date(mindate, "mindate")
        cleaned_maxdate = _validate_date(maxdate, "maxdate")
        if cleaned_mindate and cleaned_maxdate and cleaned_mindate > cleaned_maxdate:
            raise PubMedClientError(
                "invalid_date_filter",
                "mindate must not be later than maxdate.",
            )

        cleaned_sort: str | None = None
        if sort is not None:
            if not isinstance(sort, str) or sort.strip().lower() not in _VALID_SORTS:
                raise PubMedClientError(
                    "invalid_sort",
                    "sort must be 'relevance', 'pub_date', or 'date'.",
                )
            cleaned_sort = sort.strip().lower()

        params = self._build_base_params()
        params.update(
            {
                "db": "pubmed",
                "retmode": "json",
                "term": cleaned_query,
                "retmax": str(effective_retmax),
                "retstart": str(retstart),
            }
        )
        if cleaned_mindate or cleaned_maxdate:
            params["datetype"] = "pdat"
            if cleaned_mindate:
                params["mindate"] = cleaned_mindate
            if cleaned_maxdate:
                params["maxdate"] = cleaned_maxdate
        if cleaned_sort:
            params["sort"] = cleaned_sort

        raw_body = self._get_with_retries(ESEARCH_URL, params)
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, ValueError) as exc:
            raise PubMedClientError(
                "malformed_response",
                "PubMed ESearch returned invalid JSON.",
            ) from exc

        esearch_result = payload.get("esearchresult") if isinstance(payload, dict) else None
        if not isinstance(esearch_result, dict):
            raise PubMedClientError(
                "malformed_response",
                "PubMed ESearch response did not contain esearchresult.",
            )

        try:
            total_count = int(esearch_result.get("count", 0))
            actual_retstart = int(esearch_result.get("retstart", retstart))
            actual_retmax = int(esearch_result.get("retmax", effective_retmax))
        except (TypeError, ValueError) as exc:
            raise PubMedClientError(
                "malformed_response",
                "PubMed ESearch returned invalid pagination metadata.",
            ) from exc

        raw_ids = esearch_result.get("idlist", [])
        if not isinstance(raw_ids, list):
            raise PubMedClientError(
                "malformed_response",
                "PubMed ESearch returned an invalid idlist.",
            )
        pmids = tuple(str(pid).strip() for pid in raw_ids if _PMID_PATTERN.match(str(pid).strip()))

        metadata: dict[str, Any] = {
            "source": "pubmed",
            "db": "pubmed",
            "endpoint": "esearch",
            "total_count": total_count,
            "returned_count": len(pmids),
            "retstart": actual_retstart,
            "retmax": actual_retmax,
            "mindate": cleaned_mindate,
            "maxdate": cleaned_maxdate,
            "datetype": "pdat" if (cleaned_mindate or cleaned_maxdate) else None,
            "sort": cleaned_sort,
        }

        return PubMedSearchResult(
            pmids=pmids,
            total_count=total_count,
            retstart=actual_retstart,
            retmax=actual_retmax,
            metadata=metadata,
        )

    def fetch_articles(self, pmids: Sequence[str | int]) -> list[PubMedArticle]:
        """Fetch structured PubMed article metadata and abstracts for valid PMIDs."""
        validated_pmids = _validate_pmids(pmids)
        if not validated_pmids:
            return []

        articles: list[PubMedArticle] = []
        batch_size = self.config.fetch_batch_size
        for start in range(0, len(validated_pmids), batch_size):
            batch = validated_pmids[start : start + batch_size]
            params = self._build_base_params()
            params.update(
                {
                    "db": "pubmed",
                    "retmode": "xml",
                    "id": ",".join(batch),
                }
            )
            raw_xml = self._get_with_retries(EFETCH_URL, params)
            articles.extend(_parse_articles_xml(raw_xml))
        return articles
