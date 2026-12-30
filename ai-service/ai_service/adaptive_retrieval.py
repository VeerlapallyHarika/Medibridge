"""Standalone bounded adaptive evidence retrieval controller for MediBridge.

Coordinates PubMed (NCBI E-utilities) and Serper (external web search)
retrieval, converts records into unified ``EvidenceItem`` objects, deduplicates
across PMID, DOI, and normalized URL, handles single-source failures safely,
and runs a bounded iterative loop driven by an injected evaluator callback.

Important notices:
    - Callers MUST submit de-identified biomedical research queries only. Never
      send patient-identifiable information (PHI) to external search services.
    - This controller does NOT implement clinical diagnosis, treatment
      recommendations, or a clinical evidence-sufficiency algorithm. The
      injected evaluator decides ``STOP`` vs ``NEED_MORE_EVIDENCE``.
    - PubMed records and unverified Serper web search results remain clearly
      distinguished. Retrieval quantity is NOT proof of clinical evidence
      quality.

This module is standalone and is not yet integrated with ``agents.py``,
``orchestrator.py``, ``server.py``, or ``config.py``.
"""

from collections.abc import Callable, Sequence
import copy
from dataclasses import dataclass, field
import re
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from .evidence import (
    EvidenceError,
    EvidenceItem,
    from_pubmed_article,
    from_serper_item,
)
from .pubmed_client import PubMedClientError
from .serper_client import SerperClientError

DECISION_STOP = "STOP"
DECISION_NEED_MORE_EVIDENCE = "NEED_MORE_EVIDENCE"
VALID_DECISIONS: frozenset[str] = frozenset(
    {DECISION_STOP, DECISION_NEED_MORE_EVIDENCE}
)

DEFAULT_MAX_ITERATIONS = 3
MAX_ALLOWED_ITERATIONS = 10
DEFAULT_PUBMED_RETMAX = 5
DEFAULT_SERPER_NUM_RESULTS = 5

EVIDENCE_QUALITY_NOTICE = (
    "Evidence quantity does not establish clinical quality. PubMed records "
    "are not automatically assumed peer-reviewed, and external web search "
    "results are unverified and not clinically validated."
)

_DOI_PREFIX_PATTERN = re.compile(
    r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)",
    re.IGNORECASE,
)
_TRACKING_PARAM_PREFIXES = ("utm_",)
_TRACKING_PARAM_NAMES = frozenset({"fbclid", "gclid", "mc_cid", "mc_eid"})


class AdaptiveRetrievalError(Exception):
    """Raised when adaptive retrieval configuration, inputs, or evaluation fail."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class AdaptiveRetrievalConfig:
    """Strict bounds and per-source settings for adaptive evidence retrieval."""

    max_iterations: int = DEFAULT_MAX_ITERATIONS
    pubmed_retmax: int = DEFAULT_PUBMED_RETMAX
    serper_num_results: int = DEFAULT_SERPER_NUM_RESULTS
    enable_pubmed: bool = True
    enable_serper: bool = True
    serper_allowed_domains: tuple[str, ...] | None = None
    pubmed_mindate: str | None = None
    pubmed_maxdate: str | None = None
    pubmed_sort: str | None = None

    def __post_init__(self) -> None:
        if (
            isinstance(self.max_iterations, bool)
            or not isinstance(self.max_iterations, int)
            or self.max_iterations <= 0
            or self.max_iterations > MAX_ALLOWED_ITERATIONS
        ):
            raise ValueError(
                f"max_iterations must be an integer between 1 and {MAX_ALLOWED_ITERATIONS}"
            )

        if (
            isinstance(self.pubmed_retmax, bool)
            or not isinstance(self.pubmed_retmax, int)
            or self.pubmed_retmax <= 0
            or self.pubmed_retmax > 100
        ):
            raise ValueError("pubmed_retmax must be an integer between 1 and 100")

        if (
            isinstance(self.serper_num_results, bool)
            or not isinstance(self.serper_num_results, int)
            or self.serper_num_results <= 0
            or self.serper_num_results > 100
        ):
            raise ValueError("serper_num_results must be an integer between 1 and 100")

        if not isinstance(self.enable_pubmed, bool):
            raise ValueError("enable_pubmed must be a boolean")
        if not isinstance(self.enable_serper, bool):
            raise ValueError("enable_serper must be a boolean")
        if not self.enable_pubmed and not self.enable_serper:
            raise ValueError("At least one retrieval source must be enabled")

        if self.serper_allowed_domains is not None:
            if isinstance(self.serper_allowed_domains, (str, bytes, bytearray)) or not isinstance(
                self.serper_allowed_domains, Sequence
            ):
                raise ValueError(
                    "serper_allowed_domains must be a sequence of strings or None"
                )
            if not all(isinstance(d, str) and d.strip() for d in self.serper_allowed_domains):
                raise ValueError(
                    "serper_allowed_domains entries must be non-empty strings"
                )
            object.__setattr__(
                self,
                "serper_allowed_domains",
                tuple(d.strip() for d in self.serper_allowed_domains),
            )


@dataclass(frozen=True)
class EvaluationDecision:
    """Decision returned by the injected evidence evaluator callback."""

    decision: str
    reason: str = ""
    next_query: str | None = None

    def __post_init__(self) -> None:
        if not isinstance(self.decision, str) or self.decision.strip().upper() not in VALID_DECISIONS:
            raise AdaptiveRetrievalError(
                "invalid_decision",
                "Evaluator decision must be 'STOP' or 'NEED_MORE_EVIDENCE'.",
            )
        object.__setattr__(self, "decision", self.decision.strip().upper())

        if not isinstance(self.reason, str):
            raise AdaptiveRetrievalError(
                "invalid_decision",
                "Evaluator reason must be a string.",
            )
        object.__setattr__(self, "reason", self.reason.strip())

        if self.next_query is not None:
            if not isinstance(self.next_query, str):
                raise AdaptiveRetrievalError(
                    "invalid_decision",
                    "Evaluator next_query must be a string or None.",
                )
            cleaned_next = self.next_query.strip()
            object.__setattr__(self, "next_query", cleaned_next or None)

    def to_dict(self) -> dict[str, Any]:
        return {
            "decision": self.decision,
            "reason": self.reason,
            "next_query": self.next_query,
        }


@dataclass(frozen=True)
class SourceStatus:
    """Execution summary for a single evidence source within an iteration or run."""

    source: str
    status: str  # "ok", "empty", "failed", "skipped"
    retrieved_count: int
    added_count: int
    error_code: str | None = None
    error_message: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "source": self.source,
            "status": self.status,
            "retrieved_count": self.retrieved_count,
            "added_count": self.added_count,
            "error_code": self.error_code,
            "error_message": self.error_message,
        }


@dataclass(frozen=True)
class RetrievalIteration:
    """Record of one bounded retrieval iteration."""

    iteration: int
    query: str
    sources: tuple[SourceStatus, ...]
    new_evidence_count: int
    total_evidence_count: int
    evaluation: EvaluationDecision | None

    def to_dict(self) -> dict[str, Any]:
        return {
            "iteration": self.iteration,
            "query": self.query,
            "sources": [s.to_dict() for s in self.sources],
            "new_evidence_count": self.new_evidence_count,
            "total_evidence_count": self.total_evidence_count,
            "evaluation": self.evaluation.to_dict() if self.evaluation else None,
        }


@dataclass(frozen=True)
class AdaptiveRetrievalResult:
    """Structured outcome of an adaptive retrieval run."""

    original_query: str
    evidence: tuple[EvidenceItem, ...]
    iterations_completed: int
    history: tuple[RetrievalIteration, ...]
    source_statuses: tuple[SourceStatus, ...]
    stopping_reason: str
    evaluator_requested_more_evidence: bool
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "original_query": self.original_query,
            "evidence": [item.to_dict() for item in self.evidence],
            "iterations_completed": self.iterations_completed,
            "history": [entry.to_dict() for entry in self.history],
            "source_statuses": [s.to_dict() for s in self.source_statuses],
            "stopping_reason": self.stopping_reason,
            "evaluator_requested_more_evidence": self.evaluator_requested_more_evidence,
            "metadata": copy.deepcopy(self.metadata),
        }


EvidenceEvaluator = Callable[
    [str, tuple[EvidenceItem, ...], int],
    EvaluationDecision,
]


def _normalize_query(query: str) -> str:
    return re.sub(r"\s+", " ", query).strip().lower()


def _normalize_doi(doi: str | None) -> str | None:
    if not doi:
        return None
    cleaned = _DOI_PREFIX_PATTERN.sub("", doi.strip()).strip().lower()
    return cleaned or None


def _normalize_url(url: str | None) -> str | None:
    if not url:
        return None
    parsed = urlparse(url.strip())
    scheme = parsed.scheme.lower()
    netloc = (parsed.hostname or "").lower()
    if netloc.startswith("www."):
        netloc = netloc[4:]
    if not scheme or not netloc:
        return None
    if parsed.port:
        is_default_port = (scheme == "https" and parsed.port == 443) or (
            scheme == "http" and parsed.port == 80
        )
        if not is_default_port:
            netloc = f"{netloc}:{parsed.port}"

    path = parsed.path.rstrip("/") or "/"
    filtered_params = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=False)
        if k.lower() not in _TRACKING_PARAM_NAMES
        and not k.lower().startswith(_TRACKING_PARAM_PREFIXES)
    ]
    filtered_params.sort()
    query = urlencode(filtered_params)
    return urlunparse((scheme, netloc, path, "", query, ""))


def _dedupe_keys(item: EvidenceItem) -> list[str]:
    keys: list[str] = []
    if item.pmid:
        keys.append(f"pmid:{item.pmid.strip()}")
    normalized_doi = _normalize_doi(item.doi)
    if normalized_doi:
        keys.append(f"doi:{normalized_doi}")
    normalized_url = _normalize_url(item.url)
    if normalized_url:
        keys.append(f"url:{normalized_url}")
    if not keys:
        keys.append(f"id:{item.evidence_id}")
    return keys


class _EvidenceDeduplicator:
    def __init__(self) -> None:
        self._seen_keys: set[str] = set()
        self.duplicates_removed = 0

    def add_items(self, items: Sequence[EvidenceItem]) -> list[EvidenceItem]:
        added: list[EvidenceItem] = []
        for item in items:
            keys = _dedupe_keys(item)
            if any(key in self._seen_keys for key in keys):
                self.duplicates_removed += 1
                continue
            self._seen_keys.update(keys)
            added.append(item)
        return added


def _aggregate_source_statuses(
    history: Sequence[RetrievalIteration],
) -> tuple[SourceStatus, ...]:
    grouped: dict[str, list[SourceStatus]] = {}
    order: list[str] = []
    for entry in history:
        for src in entry.sources:
            if src.source not in grouped:
                grouped[src.source] = []
                order.append(src.source)
            grouped[src.source].append(src)

    aggregated: list[SourceStatus] = []
    for source_name in order:
        statuses = grouped[source_name]
        retrieved_total = sum(s.retrieved_count for s in statuses)
        added_total = sum(s.added_count for s in statuses)
        non_skipped = [s for s in statuses if s.status != "skipped"]
        if not non_skipped:
            overall_status = "skipped"
            err_code = None
            err_msg = None
        elif any(s.status == "ok" for s in non_skipped):
            overall_status = "ok"
            err_code = None
            err_msg = None
        elif any(s.status == "empty" for s in non_skipped) and not any(
            s.status == "failed" for s in non_skipped
        ):
            overall_status = "empty"
            err_code = None
            err_msg = None
        else:
            last_fail = next(
                (s for s in reversed(non_skipped) if s.status == "failed"),
                non_skipped[-1],
            )
            overall_status = "failed"
            err_code = last_fail.error_code
            err_msg = last_fail.error_message

        aggregated.append(
            SourceStatus(
                source=source_name,
                status=overall_status,
                retrieved_count=retrieved_total,
                added_count=added_total,
                error_code=err_code,
                error_message=err_msg,
            )
        )
    return tuple(aggregated)


class AdaptiveRetriever:
    """Bounded adaptive retrieval coordinator over PubMed and Serper."""

    def __init__(
        self,
        config: AdaptiveRetrievalConfig | None = None,
        *,
        pubmed_client: Any | None = None,
        serper_client: Any | None = None,
        evaluator: EvidenceEvaluator | None = None,
    ) -> None:
        self.config = config or AdaptiveRetrievalConfig()
        self._pubmed_client = pubmed_client
        self._serper_client = serper_client
        self._evaluator = evaluator

    def _get_pubmed_client(self) -> Any:
        if self._pubmed_client is None:
            from .pubmed_client import PubMedClient

            self._pubmed_client = PubMedClient()
        return self._pubmed_client

    def _get_serper_client(self) -> Any:
        if self._serper_client is None:
            from .serper_client import SerperClient

            self._serper_client = SerperClient()
        return self._serper_client

    def _retrieve_pubmed(
        self,
        query: str,
        deduper: _EvidenceDeduplicator,
    ) -> tuple[list[EvidenceItem], SourceStatus]:
        if not self.config.enable_pubmed:
            return [], SourceStatus(
                source="pubmed",
                status="skipped",
                retrieved_count=0,
                added_count=0,
            )

        try:
            client = self._get_pubmed_client()
            search_result = client.search(
                query,
                retmax=self.config.pubmed_retmax,
                mindate=self.config.pubmed_mindate,
                maxdate=self.config.pubmed_maxdate,
                sort=self.config.pubmed_sort,
            )
            pmids = getattr(search_result, "pmids", ())
            if not pmids:
                return [], SourceStatus(
                    source="pubmed",
                    status="empty",
                    retrieved_count=0,
                    added_count=0,
                )

            articles = client.fetch_articles(pmids)
            converted: list[EvidenceItem] = []
            for article in articles:
                try:
                    converted.append(from_pubmed_article(article))
                except EvidenceError:
                    # Skip malformed individual records without discarding valid hits.
                    continue

            added = deduper.add_items(converted)
            status = "ok" if converted else "empty"
            return added, SourceStatus(
                source="pubmed",
                status=status,
                retrieved_count=len(converted),
                added_count=len(added),
            )
        except PubMedClientError as exc:
            return [], SourceStatus(
                source="pubmed",
                status="failed",
                retrieved_count=0,
                added_count=0,
                error_code=exc.code,
                error_message=str(exc),
            )
        except Exception:
            return [], SourceStatus(
                source="pubmed",
                status="failed",
                retrieved_count=0,
                added_count=0,
                error_code="unexpected_error",
                error_message="PubMed retrieval failed unexpectedly.",
            )

    def _retrieve_serper(
        self,
        query: str,
        deduper: _EvidenceDeduplicator,
    ) -> tuple[list[EvidenceItem], SourceStatus]:
        if not self.config.enable_serper:
            return [], SourceStatus(
                source="web_search",
                status="skipped",
                retrieved_count=0,
                added_count=0,
            )

        try:
            client = self._get_serper_client()
            search_result = client.search(
                query,
                num_results=self.config.serper_num_results,
                allowed_domains=self.config.serper_allowed_domains,
            )
            raw_items = getattr(search_result, "results", ())
            if not raw_items:
                return [], SourceStatus(
                    source="web_search",
                    status="empty",
                    retrieved_count=0,
                    added_count=0,
                )

            converted: list[EvidenceItem] = []
            for item in raw_items:
                try:
                    converted.append(from_serper_item(item))
                except EvidenceError:
                    continue

            added = deduper.add_items(converted)
            status = "ok" if converted else "empty"
            return added, SourceStatus(
                source="web_search",
                status=status,
                retrieved_count=len(converted),
                added_count=len(added),
            )
        except SerperClientError as exc:
            return [], SourceStatus(
                source="web_search",
                status="failed",
                retrieved_count=0,
                added_count=0,
                error_code=exc.code,
                error_message=str(exc),
            )
        except Exception:
            return [], SourceStatus(
                source="web_search",
                status="failed",
                retrieved_count=0,
                added_count=0,
                error_code="unexpected_error",
                error_message="Web search retrieval failed unexpectedly.",
            )

    def retrieve(
        self,
        query: str,
        *,
        evaluator: EvidenceEvaluator | None = None,
    ) -> AdaptiveRetrievalResult:
        """Run a bounded adaptive retrieval loop for a de-identified research query."""
        if not isinstance(query, str) or not query.strip():
            raise AdaptiveRetrievalError(
                "invalid_query",
                "Retrieval query must be a non-empty string.",
            )

        original_query = query.strip()
        active_evaluator = self._evaluator if evaluator is None else evaluator

        deduper = _EvidenceDeduplicator()
        collected: list[EvidenceItem] = []
        history: list[RetrievalIteration] = []
        seen_queries: set[str] = set()

        current_query = original_query
        evaluator_requested_more = False
        stopping_reason = "max_iterations_reached"

        for iteration in range(1, self.config.max_iterations + 1):
            seen_queries.add(_normalize_query(current_query))

            # Query PubMed before Serper so peer-reviewed database records take
            # precedence during cross-source deduplication.
            pubmed_added, pubmed_status = self._retrieve_pubmed(current_query, deduper)
            serper_added, serper_status = self._retrieve_serper(current_query, deduper)

            iteration_added = pubmed_added + serper_added
            collected.extend(iteration_added)
            iteration_sources = (pubmed_status, serper_status)

            enabled_statuses = [s for s in iteration_sources if s.status != "skipped"]
            all_enabled_failed = bool(enabled_statuses) and all(
                s.status == "failed" for s in enabled_statuses
            )

            evaluation: EvaluationDecision | None = None
            if all_enabled_failed:
                history.append(
                    RetrievalIteration(
                        iteration=iteration,
                        query=current_query,
                        sources=iteration_sources,
                        new_evidence_count=len(iteration_added),
                        total_evidence_count=len(collected),
                        evaluation=None,
                    )
                )
                stopping_reason = "all_sources_failed"
                break

            if active_evaluator is None:
                history.append(
                    RetrievalIteration(
                        iteration=iteration,
                        query=current_query,
                        sources=iteration_sources,
                        new_evidence_count=len(iteration_added),
                        total_evidence_count=len(collected),
                        evaluation=None,
                    )
                )
                stopping_reason = "evaluator_not_provided"
                break

            try:
                raw_decision = active_evaluator(
                    current_query,
                    tuple(collected),
                    iteration,
                )
            except AdaptiveRetrievalError:
                raise
            except Exception as exc:
                raise AdaptiveRetrievalError(
                    "evaluator_failed",
                    "Evidence evaluator callback failed.",
                ) from exc

            if not isinstance(raw_decision, EvaluationDecision):
                raise AdaptiveRetrievalError(
                    "invalid_decision",
                    "Evaluator callback must return an EvaluationDecision instance.",
                )
            evaluation = raw_decision

            history.append(
                RetrievalIteration(
                    iteration=iteration,
                    query=current_query,
                    sources=iteration_sources,
                    new_evidence_count=len(iteration_added),
                    total_evidence_count=len(collected),
                    evaluation=evaluation,
                )
            )

            if evaluation.decision == DECISION_STOP:
                stopping_reason = "evaluator_stop"
                break

            evaluator_requested_more = True

            if iteration >= self.config.max_iterations:
                stopping_reason = "max_iterations_reached"
                break

            if not evaluation.next_query:
                stopping_reason = "missing_follow_up_query"
                break

            if _normalize_query(evaluation.next_query) in seen_queries:
                stopping_reason = "repeated_query"
                break

            current_query = evaluation.next_query

        pubmed_count = sum(1 for item in collected if item.source_type == "pubmed")
        web_search_count = sum(
            1 for item in collected if item.source_type == "web_search"
        )
        metadata: dict[str, Any] = {
            "pubmed_count": pubmed_count,
            "web_search_count": web_search_count,
            "total_evidence_count": len(collected),
            "duplicates_removed": deduper.duplicates_removed,
            "max_iterations": self.config.max_iterations,
            "queries_executed": [entry.query for entry in history],
            "notice": EVIDENCE_QUALITY_NOTICE,
        }

        return AdaptiveRetrievalResult(
            original_query=original_query,
            evidence=tuple(collected),
            iterations_completed=len(history),
            history=tuple(history),
            source_statuses=_aggregate_source_statuses(history),
            stopping_reason=stopping_reason,
            evaluator_requested_more_evidence=evaluator_requested_more,
            metadata=metadata,
        )
