"""Standalone Serper (Google Search API) web evidence client for MediBridge.

Important privacy notice:
    Callers MUST submit de-identified biomedical research queries only. Never
    send patient-identifiable information (names, DOBs, MRNs, contact details,
    or free-text clinical notes containing PHI) to external search providers.

Important evidence-quality notice:
    Results returned by this module are external WEB SEARCH results
    (``source_type="web_search"``, ``peer_reviewed=False``,
    ``clinically_validated=False``). They MUST NOT be represented as verified
    peer-reviewed evidence or clinically validated medical guidance.

Official Serper API endpoint used:
    - ``POST https://google.serper.dev/search``

Uses only the Python standard library (no additional dependencies).
Reads ``SERPER_API_KEY`` from the environment, never exposes it in logs,
``repr`` output, or error messages, applies explicit timeouts and bounded
retries for transient failures and HTTP 429/5xx responses, and optionally
restricts searches to trusted medical domains.

This module is standalone and is not yet wired into the five-agent workflow or
HTTP server.
"""

from collections.abc import Callable, Sequence
import copy
from dataclasses import dataclass, field
import json
import os
import re
import time
import socket
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

SERPER_SEARCH_URL = "https://google.serper.dev/search"
DEFAULT_USER_AGENT = "MediBridge-Research-AI/1.0 (Serper web evidence client)"
DEFAULT_NUM_RESULTS = 10
DEFAULT_MAX_NUM_RESULTS = 100
DEFAULT_TIMEOUT_SECONDS = 15.0
DEFAULT_MAX_RETRIES = 2
DEFAULT_RETRY_BACKOFF_SECONDS = 0.5
DEFAULT_MAX_RETRY_AFTER_SECONDS = 10.0

TRUSTED_MEDICAL_DOMAINS: tuple[str, ...] = (
    "pubmed.ncbi.nlm.nih.gov",
    "ncbi.nlm.nih.gov",
    "who.int",
    "cdc.gov",
    "nih.gov",
    "medlineplus.gov",
    "nice.org.uk",
    "cochranelibrary.com",
)

WEB_SEARCH_DISCLAIMER = (
    "External web search results only. Not peer-reviewed evidence and not "
    "clinically validated. Verify against authoritative clinical guidelines "
    "and qualified clinical judgement."
)

_RETRYABLE_HTTP_STATUS = frozenset({429, 500, 502, 503, 504})
_DOMAIN_PATTERN = re.compile(
    r"^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$"
)
_COUNTRY_PATTERN = re.compile(r"^[a-z]{2}$")
_LANGUAGE_PATTERN = re.compile(r"^[a-z]{2}(?:-[a-z]{2})?$")


class SerperClientError(Exception):
    """Raised when Serper validation, auth, transport, or parsing fails safely."""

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
class SerperConfig:
    """Explicit configuration for Serper Google Search API requests."""

    api_key: str | None = field(default=None, repr=False)
    endpoint: str = SERPER_SEARCH_URL
    default_num_results: int = DEFAULT_NUM_RESULTS
    max_num_results: int = DEFAULT_MAX_NUM_RESULTS
    default_country: str | None = None
    default_language: str | None = None
    timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS
    max_retries: int = DEFAULT_MAX_RETRIES
    retry_backoff_seconds: float = DEFAULT_RETRY_BACKOFF_SECONDS
    user_agent: str = DEFAULT_USER_AGENT

    def __post_init__(self) -> None:
        if self.api_key is not None:
            if not isinstance(self.api_key, str):
                raise ValueError("api_key must be a string or None")
            cleaned_key = self.api_key.strip()
            object.__setattr__(self, "api_key", cleaned_key or None)

        if not isinstance(self.endpoint, str) or not self.endpoint.strip().startswith(
            "https://"
        ):
            raise ValueError("endpoint must be a valid https:// URL")
        object.__setattr__(self, "endpoint", self.endpoint.strip())

        if (
            isinstance(self.max_num_results, bool)
            or not isinstance(self.max_num_results, int)
            or self.max_num_results <= 0
        ):
            raise ValueError("max_num_results must be a positive integer")

        if (
            isinstance(self.default_num_results, bool)
            or not isinstance(self.default_num_results, int)
            or self.default_num_results <= 0
            or self.default_num_results > self.max_num_results
        ):
            raise ValueError(
                "default_num_results must be between 1 and max_num_results"
            )

        if self.default_country is not None:
            normalized_country = _normalize_country_value(self.default_country)
            object.__setattr__(self, "default_country", normalized_country)

        if self.default_language is not None:
            normalized_language = _normalize_language_value(self.default_language)
            object.__setattr__(self, "default_language", normalized_language)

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

        if not isinstance(self.user_agent, str) or not self.user_agent.strip():
            raise ValueError("user_agent must be a non-empty string")
        object.__setattr__(self, "user_agent", self.user_agent.strip())


def _normalize_country_value(value: Any) -> str:
    if not isinstance(value, str) or not _COUNTRY_PATTERN.match(value.strip().lower()):
        raise ValueError("country must be a 2-letter ISO country code")
    return value.strip().lower()


def _normalize_language_value(value: Any) -> str:
    if not isinstance(value, str) or not _LANGUAGE_PATTERN.match(value.strip().lower()):
        raise ValueError("language must be a 2-letter language code (e.g., 'en' or 'en-us')")
    return value.strip().lower()


def get_serper_config() -> SerperConfig:
    """Build SerperConfig reading SERPER_API_KEY from the environment."""
    api_key = os.getenv("SERPER_API_KEY", "").strip() or None
    return SerperConfig(api_key=api_key)


@dataclass(frozen=True)
class SerperSearchItem:
    """Single external web search result (NOT peer-reviewed or validated)."""

    title: str
    url: str
    snippet: str
    domain: str
    position: int
    query: str
    source_type: str = "web_search"
    peer_reviewed: bool = False
    clinically_validated: bool = False
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "title": self.title,
            "url": self.url,
            "snippet": self.snippet,
            "domain": self.domain,
            "position": self.position,
            "query": self.query,
            "source_type": self.source_type,
            "peer_reviewed": self.peer_reviewed,
            "clinically_validated": self.clinically_validated,
            "metadata": copy.deepcopy(self.metadata),
        }


@dataclass(frozen=True)
class SerperSearchResult:
    """Structured response from a Serper external web search."""

    query: str
    effective_query: str
    results: tuple[SerperSearchItem, ...]
    allowed_domains: tuple[str, ...] = ()
    source_type: str = "web_search"
    clinically_validated: bool = False
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "query": self.query,
            "effective_query": self.effective_query,
            "results": [item.to_dict() for item in self.results],
            "allowed_domains": list(self.allowed_domains),
            "source_type": self.source_type,
            "clinically_validated": self.clinically_validated,
            "metadata": copy.deepcopy(self.metadata),
        }


def _extract_domain(url: str) -> str:
    if not url:
        return ""
    parsed = urlparse(url)
    host = (parsed.hostname or "").strip().lower()
    if host.startswith("www."):
        host = host[4:]
    return host


def _validate_allowed_domains(
    allowed_domains: Sequence[str] | None,
) -> tuple[str, ...]:
    if allowed_domains is None:
        return ()
    if isinstance(allowed_domains, (str, bytes, bytearray)) or not isinstance(
        allowed_domains, Sequence
    ):
        raise SerperClientError(
            "invalid_domain",
            "allowed_domains must be a sequence of domain strings.",
        )

    normalized: list[str] = []
    seen: set[str] = set()
    for raw in allowed_domains:
        if not isinstance(raw, str) or not raw.strip():
            raise SerperClientError(
                "invalid_domain",
                "Each allowed domain must be a non-empty hostname string.",
            )
        candidate = raw.strip().lower()
        if "://" in candidate or "/" in candidate or " " in candidate:
            raise SerperClientError(
                "invalid_domain",
                "Allowed domains must be hostnames without schemes or paths.",
            )
        if candidate.startswith("www."):
            candidate = candidate[4:]
        if not _DOMAIN_PATTERN.match(candidate):
            raise SerperClientError(
                "invalid_domain",
                "Allowed domain is not a valid hostname.",
            )
        if candidate not in seen:
            seen.add(candidate)
            normalized.append(candidate)
    return tuple(normalized)


def _domain_matches(domain: str, allowed_domains: tuple[str, ...]) -> bool:
    if not allowed_domains:
        return True
    if not domain:
        return False
    return any(
        domain == allowed or domain.endswith(f".{allowed}")
        for allowed in allowed_domains
    )


def _apply_domain_filter_to_query(
    query: str,
    allowed_domains: tuple[str, ...],
) -> str:
    if not allowed_domains:
        return query
    if len(allowed_domains) == 1:
        return f"{query} site:{allowed_domains[0]}"
    clauses = " OR ".join(f"site:{domain}" for domain in allowed_domains)
    return f"{query} ({clauses})"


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


def _default_transport(
    url: str,
    headers: dict[str, str],
    body: bytes,
    timeout_seconds: float,
) -> tuple[int, dict[str, str], bytes]:
    request = Request(url, data=body, headers=headers, method="POST")
    try:
        with urlopen(request, timeout=timeout_seconds) as response:
            status = int(response.status)
            resp_headers = {k.lower(): v for k, v in response.headers.items()}
            resp_body = response.read()
            return status, resp_headers, resp_body
    except HTTPError as exc:
        resp_headers = (
            {k.lower(): v for k, v in exc.headers.items()} if exc.headers else {}
        )
        return int(exc.code), resp_headers, b""


class SerperClient:
    """Retry-safe client for external biomedical web searches via Serper.

    Callers must submit de-identified queries only and must never send PHI.
    Returned results are unverified web search hits, not peer-reviewed studies
    or clinically validated medical guidance.
    """

    def __init__(
        self,
        config: SerperConfig | None = None,
        *,
        transport: Callable[
            [str, dict[str, str], bytes, float],
            tuple[int, dict[str, str], bytes],
        ]
        | None = None,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self.config = config or get_serper_config()
        self._transport = transport or _default_transport
        self._sleep = sleep_fn

    def _post_with_retries(self, payload: dict[str, Any]) -> bytes:
        if not self.config.api_key:
            raise SerperClientError(
                "missing_api_key",
                "SERPER_API_KEY is not configured.",
            )

        body = json.dumps(payload).encode("utf-8")
        headers = {
            "X-API-KEY": self.config.api_key,
            "Content-Type": "application/json",
            "User-Agent": self.config.user_agent,
            "Accept": "application/json",
        }

        max_attempts = self.config.max_retries + 1
        for attempt in range(max_attempts):
            try:
                status, resp_headers, resp_body = self._transport(
                    self.config.endpoint,
                    headers,
                    body,
                    self.config.timeout_seconds,
                )
            except (TimeoutError, socket.timeout) as exc:
                if attempt + 1 >= max_attempts:
                    raise SerperClientError(
                        "timeout",
                        "Serper search request timed out.",
                    ) from exc
                self._sleep(self.config.retry_backoff_seconds * (2**attempt))
                continue
            except (URLError, OSError) as exc:
                if attempt + 1 >= max_attempts:
                    raise SerperClientError(
                        "network_error",
                        "Failed to communicate with Serper search API.",
                    ) from exc
                self._sleep(self.config.retry_backoff_seconds * (2**attempt))
                continue
            except SerperClientError:
                raise
            except Exception as exc:
                raise SerperClientError(
                    "network_error",
                    "Unexpected failure while contacting Serper search API.",
                ) from exc

            if 200 <= status < 300:
                return resp_body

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
                raise SerperClientError(
                    "rate_limited",
                    "Serper search API rate limit exceeded.",
                    status_code=status,
                )
            if 500 <= status < 600:
                raise SerperClientError(
                    "server_error",
                    "Serper search API returned a server error.",
                    status_code=status,
                )
            raise SerperClientError(
                "http_error",
                "Serper search API rejected the request.",
                status_code=status,
            )

        raise SerperClientError(
            "network_error",
            "Serper search request failed after retries.",
        )

    def search(
        self,
        query: str,
        *,
        num_results: int | None = None,
        country: str | None = None,
        language: str | None = None,
        allowed_domains: Sequence[str] | None = None,
    ) -> SerperSearchResult:
        """Execute a de-identified web search via Serper.

        Never submit patient-identifiable information (PHI). Returned entries
        are unverified web search hits, not clinically validated evidence.
        """
        if not isinstance(query, str) or not query.strip():
            raise SerperClientError(
                "invalid_query",
                "Search query must be a non-empty string.",
            )
        cleaned_query = query.strip()

        effective_num = (
            self.config.default_num_results if num_results is None else num_results
        )
        if (
            isinstance(effective_num, bool)
            or not isinstance(effective_num, int)
            or effective_num <= 0
            or effective_num > self.config.max_num_results
        ):
            raise SerperClientError(
                "invalid_limit",
                f"num_results must be an integer between 1 and {self.config.max_num_results}.",
            )

        effective_country = self.config.default_country
        if country is not None:
            try:
                effective_country = _normalize_country_value(country)
            except ValueError as exc:
                raise SerperClientError(
                    "invalid_locale",
                    "country must be a 2-letter ISO country code.",
                ) from exc

        effective_language = self.config.default_language
        if language is not None:
            try:
                effective_language = _normalize_language_value(language)
            except ValueError as exc:
                raise SerperClientError(
                    "invalid_locale",
                    "language must be a 2-letter language code (e.g., 'en' or 'en-us').",
                ) from exc

        domains = _validate_allowed_domains(allowed_domains)
        effective_query = _apply_domain_filter_to_query(cleaned_query, domains)

        request_payload: dict[str, Any] = {
            "q": effective_query,
            "num": effective_num,
        }
        if effective_country:
            request_payload["gl"] = effective_country
        if effective_language:
            request_payload["hl"] = effective_language

        raw_body = self._post_with_retries(request_payload)
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, ValueError) as exc:
            raise SerperClientError(
                "malformed_response",
                "Serper search API returned invalid JSON.",
            ) from exc

        if not isinstance(payload, dict):
            raise SerperClientError(
                "malformed_response",
                "Serper search API response must be a JSON object.",
            )

        raw_organic = payload.get("organic", [])
        if not isinstance(raw_organic, list):
            raise SerperClientError(
                "malformed_response",
                "Serper search API returned an invalid organic results list.",
            )

        items: list[SerperSearchItem] = []
        for idx, entry in enumerate(raw_organic, start=1):
            if not isinstance(entry, dict):
                continue

            raw_url = entry.get("link", "")
            url = raw_url.strip() if isinstance(raw_url, str) else ""
            domain = _extract_domain(url)
            if not _domain_matches(domain, domains):
                continue

            raw_title = entry.get("title", "")
            title = raw_title.strip() if isinstance(raw_title, str) else ""
            raw_snippet = entry.get("snippet", "")
            snippet = raw_snippet.strip() if isinstance(raw_snippet, str) else ""

            raw_position = entry.get("position")
            if (
                isinstance(raw_position, int)
                and not isinstance(raw_position, bool)
                and raw_position > 0
            ):
                position = raw_position
            else:
                position = idx

            raw_date = entry.get("date")
            published_date = (
                raw_date.strip()
                if isinstance(raw_date, str) and raw_date.strip()
                else None
            )

            item_metadata: dict[str, Any] = {
                "source": "serper",
                "source_type": "web_search",
                "peer_reviewed": False,
                "clinically_validated": False,
                "domain": domain,
                "url": url,
                "position": position,
                "published_date": published_date,
                "disclaimer": WEB_SEARCH_DISCLAIMER,
            }

            items.append(
                SerperSearchItem(
                    title=title,
                    url=url,
                    snippet=snippet,
                    domain=domain,
                    position=position,
                    query=cleaned_query,
                    source_type="web_search",
                    peer_reviewed=False,
                    clinically_validated=False,
                    metadata=item_metadata,
                )
            )

        metadata: dict[str, Any] = {
            "source": "serper",
            "source_type": "web_search",
            "peer_reviewed": False,
            "clinically_validated": False,
            "num_requested": effective_num,
            "returned_count": len(items),
            "country": effective_country,
            "language": effective_language,
            "allowed_domains": list(domains),
            "disclaimer": WEB_SEARCH_DISCLAIMER,
        }

        return SerperSearchResult(
            query=cleaned_query,
            effective_query=effective_query,
            results=tuple(items),
            allowed_domains=domains,
            source_type="web_search",
            clinically_validated=False,
            metadata=metadata,
        )
