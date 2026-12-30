"""Unified three-source retrieval pipeline for MediBridge.

Coordinates:
    1. Local Qdrant semantic vector retrieval (via ``embeddings.py`` and
       ``vector_store.py``).
    2. PubMed / NCBI E-utilities retrieval (via ``pubmed_client.py``).
    3. Serper external web search (via ``serper_client.py``).
    4. Conversion into unified ``EvidenceItem`` records (via ``evidence.py``).
    5. Cross-source deduplication and bounded adaptive iterations (reusing
       ``adaptive_retrieval.py``).

Important privacy & safety notices:
    - Accept de-identified biomedical research queries ONLY. Never pass full
      patient records, patient_context objects, or PHI to external services.
    - Automated privacy-validation callbacks reduce accidental leakage but
      CANNOT guarantee complete PHI detection.
    - This pipeline is standalone and is NOT yet integrated into the five-agent
      CrewAI workflow, ``orchestrator.py``, or ``server.py``.
    - Retrieval count is NOT proof of clinical evidence quality.

Local Qdrant records use the formally supported ``source_type="qdrant"`` in
``evidence.VALID_SOURCE_TYPES`` and are constructed via the standard validated
``EvidenceItem`` constructor.
"""

from collections.abc import Callable, Sequence
import copy
from dataclasses import dataclass, field
from datetime import datetime, timezone
import hashlib
import re
from typing import Any

from .adaptive_retrieval import (
    DECISION_NEED_MORE_EVIDENCE,
    DECISION_STOP,
    EVIDENCE_QUALITY_NOTICE,
    AdaptiveRetrievalConfig,
    AdaptiveRetrievalError,
    AdaptiveRetriever,
    EvaluationDecision,
    EvidenceEvaluator,
    RetrievalIteration,
    SourceStatus,
    _EvidenceDeduplicator,
)
from .embeddings import EmbeddingError
from .evidence import EvidenceError, EvidenceItem
from .vector_store import SearchResult, VectorStoreError

SOURCE_QDRANT = "qdrant"
SOURCE_PUBMED = "pubmed"
SOURCE_WEB_SEARCH = "web_search"

DEFAULT_QDRANT_LIMIT = 5
_PMID_PATTERN = re.compile(r"^[1-9]\d{0,15}$")

PRIVACY_LIMITATION_NOTICE = (
    "Automated privacy checks reduce risk but cannot guarantee complete PHI "
    "detection. Callers remain responsible for submitting de-identified "
    "biomedical research queries only."
)


class RetrievalPipelineError(Exception):
    """Raised when retrieval pipeline validation or privacy checks fail safely."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class PrivacyCheckResult:
    """Result returned by an injected query privacy-validation callback."""

    allowed: bool
    reason: str = ""

    def __post_init__(self) -> None:
        if not isinstance(self.allowed, bool):
            raise ValueError("allowed must be a boolean")
        if not isinstance(self.reason, str):
            raise ValueError("reason must be a string")


PrivacyValidator = Callable[[str], bool | PrivacyCheckResult]


@dataclass(frozen=True)
class RetrievalPipelineConfig:
    """Configuration for the unified Qdrant + PubMed + Serper pipeline."""

    enable_qdrant: bool = True
    enable_pubmed: bool = True
    enable_serper: bool = True
    qdrant_limit: int = DEFAULT_QDRANT_LIMIT
    qdrant_filters: dict[str, Any] | None = None
    qdrant_score_threshold: float | None = None
    max_iterations: int = 1
    pubmed_retmax: int = 5
    serper_num_results: int = 5
    serper_allowed_domains: tuple[str, ...] | None = None
    pubmed_mindate: str | None = None
    pubmed_maxdate: str | None = None
    pubmed_sort: str | None = None

    def __post_init__(self) -> None:
        for flag_name in ("enable_qdrant", "enable_pubmed", "enable_serper"):
            if not isinstance(getattr(self, flag_name), bool):
                raise ValueError(f"{flag_name} must be a boolean")

        if not (self.enable_qdrant or self.enable_pubmed or self.enable_serper):
            raise ValueError("At least one retrieval source must be enabled")

        if (
            isinstance(self.qdrant_limit, bool)
            or not isinstance(self.qdrant_limit, int)
            or self.qdrant_limit <= 0
            or self.qdrant_limit > 100
        ):
            raise ValueError("qdrant_limit must be an integer between 1 and 100")

        if self.qdrant_filters is not None:
            if not isinstance(self.qdrant_filters, dict):
                raise ValueError("qdrant_filters must be a dictionary or None")
            object.__setattr__(
                self, "qdrant_filters", copy.deepcopy(self.qdrant_filters)
            )

        if self.qdrant_score_threshold is not None:
            if isinstance(self.qdrant_score_threshold, bool) or not isinstance(
                self.qdrant_score_threshold, (int, float)
            ):
                raise ValueError("qdrant_score_threshold must be a number or None")

        if (
            isinstance(self.max_iterations, bool)
            or not isinstance(self.max_iterations, int)
            or self.max_iterations <= 0
            or self.max_iterations > 10
        ):
            raise ValueError("max_iterations must be an integer between 1 and 10")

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

        if self.serper_allowed_domains is not None:
            if isinstance(self.serper_allowed_domains, (str, bytes, bytearray)) or not isinstance(
                self.serper_allowed_domains, Sequence
            ):
                raise ValueError(
                    "serper_allowed_domains must be a sequence of strings or None"
                )
            object.__setattr__(
                self,
                "serper_allowed_domains",
                tuple(d.strip() for d in self.serper_allowed_domains),
            )


@dataclass(frozen=True)
class RetrievalPipelineResult:
    """Structured result combining Qdrant, PubMed, and Serper retrieval."""

    original_query: str
    evidence: tuple[EvidenceItem, ...]
    evidence_by_source: dict[str, tuple[EvidenceItem, ...]]
    total_evidence_count: int
    duplicate_count: int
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
            "evidence_by_source": {
                src: [item.to_dict() for item in items]
                for src, items in self.evidence_by_source.items()
            },
            "total_evidence_count": self.total_evidence_count,
            "duplicate_count": self.duplicate_count,
            "iterations_completed": self.iterations_completed,
            "history": [entry.to_dict() for entry in self.history],
            "source_statuses": [s.to_dict() for s in self.source_statuses],
            "stopping_reason": self.stopping_reason,
            "evaluator_requested_more_evidence": self.evaluator_requested_more_evidence,
            "metadata": copy.deepcopy(self.metadata),
        }


def _optional_clean_str(value: Any) -> str | None:
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return None


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _qdrant_result_to_evidence(
    result: SearchResult,
    *,
    retrieved_at: str | None = None,
) -> EvidenceItem:
    """Convert a Qdrant ``SearchResult`` into an ``EvidenceItem`` without fabricating metadata."""
    chunk_meta = copy.deepcopy(result.metadata) if isinstance(result.metadata, dict) else {}
    src_meta = (
        copy.deepcopy(result.source_metadata)
        if isinstance(result.source_metadata, dict)
        else {}
    )
    doc_meta = (
        copy.deepcopy(chunk_meta.get("document_metadata"))
        if isinstance(chunk_meta.get("document_metadata"), dict)
        else {}
    )

    # Preserve genuine identifiers ONLY when already stored in source_metadata.
    raw_pmid = _optional_clean_str(src_meta.get("pmid"))
    pmid = raw_pmid if raw_pmid and _PMID_PATTERN.match(raw_pmid) else None
    doi = _optional_clean_str(src_meta.get("doi"))
    url = _optional_clean_str(src_meta.get("url"))
    publication_date = _optional_clean_str(src_meta.get("publication_date"))
    journal = _optional_clean_str(src_meta.get("journal"))

    raw_authors = src_meta.get("authors")
    authors: tuple[str, ...] = (
        tuple(a.strip() for a in raw_authors if isinstance(a, str) and a.strip())
        if isinstance(raw_authors, Sequence) and not isinstance(raw_authors, (str, bytes))
        else ()
    )

    title = (
        _optional_clean_str(src_meta.get("title"))
        or _optional_clean_str(doc_meta.get("title"))
        or _optional_clean_str(result.document_name)
        or ""
    )
    content = result.text.strip() if isinstance(result.text, str) else ""
    source_name = (
        _optional_clean_str(result.source)
        or _optional_clean_str(result.document_name)
        or SOURCE_QDRANT
    )

    # Label strictly as "qdrant" so local indexed documents are never conflated
    # with live external web search or unverified PubMed fetches.
    id_material = "\x1f".join(
        [SOURCE_QDRANT, result.chunk_id or result.point_id, result.document_name, str(result.page_number)]
    )
    evidence_id = f"ev-{hashlib.sha256(id_material.encode('utf-8')).hexdigest()[:24]}"

    combined_metadata: dict[str, Any] = {
        "retrieval_origin": SOURCE_QDRANT,
        "point_id": result.point_id,
        "chunk_id": result.chunk_id,
        "score": float(result.score),
        "document_name": result.document_name,
        "page_number": result.page_number,
        "source": result.source,
        "embedding_model": result.embedding_model,
        "source_metadata": src_meta,
    }
    if doc_meta:
        combined_metadata["document_metadata"] = doc_meta

    # Construct through the standard validated EvidenceItem constructor.
    return EvidenceItem(
        evidence_id=evidence_id,
        title=title,
        content=content,
        source_name=source_name,
        source_type=SOURCE_QDRANT,
        url=url,
        doi=doi,
        pmid=pmid,
        authors=authors,
        publication_date=publication_date,
        journal=journal,
        peer_reviewed=None,
        clinically_validated=False,
        retrieved_at=retrieved_at or _utc_now_iso(),
        metadata=combined_metadata,
    )


def _check_privacy(
    query: str,
    validator: PrivacyValidator | None,
) -> None:
    if validator is None:
        return
    try:
        outcome = validator(query)
    except Exception as exc:
        raise RetrievalPipelineError(
            "privacy_check_failed",
            "Privacy validation callback failed.",
        ) from exc

    if isinstance(outcome, PrivacyCheckResult):
        if not outcome.allowed:
            raise RetrievalPipelineError(
                "privacy_check_rejected",
                "Query rejected by privacy validation before external retrieval.",
            )
        return

    if isinstance(outcome, bool):
        if not outcome:
            raise RetrievalPipelineError(
                "privacy_check_rejected",
                "Query rejected by privacy validation before external retrieval.",
            )
        return

    raise RetrievalPipelineError(
        "privacy_check_failed",
        "Privacy validation callback returned an invalid result type.",
    )


def _merge_and_deduplicate(
    pubmed_items: Sequence[EvidenceItem],
    qdrant_items: Sequence[EvidenceItem],
    web_items: Sequence[EvidenceItem],
) -> tuple[tuple[EvidenceItem, ...], int]:
    """Deduplicate across all sources prioritizing PubMed > Qdrant > web_search."""
    deduper = _EvidenceDeduplicator()
    ordered_added: list[EvidenceItem] = []
    ordered_added.extend(deduper.add_items(pubmed_items))
    ordered_added.extend(deduper.add_items(qdrant_items))
    ordered_added.extend(deduper.add_items(web_items))
    return tuple(ordered_added), deduper.duplicates_removed


def _group_by_source(
    evidence: Sequence[EvidenceItem],
) -> dict[str, tuple[EvidenceItem, ...]]:
    return {
        SOURCE_QDRANT: tuple(e for e in evidence if e.source_type == SOURCE_QDRANT),
        SOURCE_PUBMED: tuple(e for e in evidence if e.source_type == SOURCE_PUBMED),
        SOURCE_WEB_SEARCH: tuple(
            e for e in evidence if e.source_type == SOURCE_WEB_SEARCH
        ),
    }


class RetrievalPipeline:
    """Unified coordinator for Qdrant, PubMed, and Serper biomedical retrieval."""

    def __init__(
        self,
        config: RetrievalPipelineConfig | None = None,
        *,
        embedder: Any | None = None,
        vector_store: Any | None = None,
        pubmed_client: Any | None = None,
        serper_client: Any | None = None,
        evaluator: EvidenceEvaluator | None = None,
        privacy_validator: PrivacyValidator | None = None,
    ) -> None:
        self.config = config or RetrievalPipelineConfig()
        self._embedder = embedder
        self._vector_store = vector_store
        self._pubmed_client = pubmed_client
        self._serper_client = serper_client
        self._evaluator = evaluator
        self._privacy_validator = privacy_validator

    def _get_embedder(self) -> Any:
        if self._embedder is None:
            from .embeddings import get_default_embedder

            self._embedder = get_default_embedder()
        return self._embedder

    def _get_vector_store(self) -> Any:
        if self._vector_store is None:
            from .vector_store import QdrantVectorStore

            self._vector_store = QdrantVectorStore()
        return self._vector_store

    def _retrieve_qdrant(self, query: str) -> tuple[list[EvidenceItem], SourceStatus]:
        if not self.config.enable_qdrant:
            return [], SourceStatus(
                source=SOURCE_QDRANT,
                status="skipped",
                retrieved_count=0,
                added_count=0,
            )

        try:
            # Check collection availability and point count BEFORE loading/running
            # the heavy transformer embedding model.
            vector_store = self._get_vector_store()
            info = vector_store.get_collection_info()
            if info.points_count == 0:
                return [], SourceStatus(
                    source=SOURCE_QDRANT,
                    status="empty",
                    retrieved_count=0,
                    added_count=0,
                )

            embedder = self._get_embedder()
            vectors = embedder.embed_texts([query])
            if not vectors:
                return [], SourceStatus(
                    source=SOURCE_QDRANT,
                    status="failed",
                    retrieved_count=0,
                    added_count=0,
                    error_code="embedding_failed",
                    error_message="Failed to generate query embedding.",
                )
            query_vector = vectors[0]

            hits = vector_store.search(
                query_vector,
                limit=self.config.qdrant_limit,
                filters=self.config.qdrant_filters,
                score_threshold=self.config.qdrant_score_threshold,
            )
            if not hits:
                return [], SourceStatus(
                    source=SOURCE_QDRANT,
                    status="empty",
                    retrieved_count=0,
                    added_count=0,
                )

            items: list[EvidenceItem] = []
            for hit in hits:
                if not isinstance(hit, SearchResult) or not (hit.text or "").strip():
                    continue
                try:
                    items.append(_qdrant_result_to_evidence(hit))
                except EvidenceError:
                    continue
            if not items:
                return [], SourceStatus(
                    source=SOURCE_QDRANT,
                    status="empty",
                    retrieved_count=0,
                    added_count=0,
                )

            return items, SourceStatus(
                source=SOURCE_QDRANT,
                status="ok",
                retrieved_count=len(items),
                added_count=len(items),
            )
        except EmbeddingError as exc:
            return [], SourceStatus(
                source=SOURCE_QDRANT,
                status="failed",
                retrieved_count=0,
                added_count=0,
                error_code=exc.code,
                error_message=str(exc),
            )
        except VectorStoreError as exc:
            if exc.code == "collection_not_found":
                return [], SourceStatus(
                    source=SOURCE_QDRANT,
                    status="empty",
                    retrieved_count=0,
                    added_count=0,
                    error_code=exc.code,
                    error_message=str(exc),
                )
            return [], SourceStatus(
                source=SOURCE_QDRANT,
                status="failed",
                retrieved_count=0,
                added_count=0,
                error_code=exc.code,
                error_message=str(exc),
            )
        except Exception:
            return [], SourceStatus(
                source=SOURCE_QDRANT,
                status="failed",
                retrieved_count=0,
                added_count=0,
                error_code="unexpected_error",
                error_message="Local vector-store retrieval failed unexpectedly.",
            )

    def retrieve(
        self,
        query: str,
        *,
        evaluator: EvidenceEvaluator | None = None,
        privacy_validator: PrivacyValidator | None = None,
    ) -> RetrievalPipelineResult:
        """Execute unified local + external retrieval for a de-identified query."""
        if not isinstance(query, str) or not query.strip():
            raise RetrievalPipelineError(
                "invalid_query",
                "Research query must be a non-empty string.",
            )
        cleaned_query = query.strip()

        active_privacy_validator = (
            self._privacy_validator if privacy_validator is None else privacy_validator
        )
        active_evaluator = self._evaluator if evaluator is None else evaluator

        has_external = self.config.enable_pubmed or self.config.enable_serper
        if has_external:
            _check_privacy(cleaned_query, active_privacy_validator)

        # 1. Local Qdrant semantic retrieval (run once for original query).
        qdrant_items, qdrant_status = self._retrieve_qdrant(cleaned_query)

        # 2. If no external sources are enabled, finalize Qdrant-only result.
        if not has_external:
            deduped_qdrant, dup_count = _merge_and_deduplicate([], qdrant_items, [])
            eval_decision: EvaluationDecision | None = None
            eval_requested_more = False
            if qdrant_status.status == "failed":
                stopping_reason = "all_sources_failed"
            elif active_evaluator is None:
                stopping_reason = "evaluator_not_provided"
            else:
                try:
                    raw_decision = active_evaluator(cleaned_query, deduped_qdrant, 1)
                except Exception as exc:
                    raise RetrievalPipelineError(
                        "evaluator_failed",
                        "Evidence evaluator callback failed.",
                    ) from exc
                if not isinstance(raw_decision, EvaluationDecision):
                    raise RetrievalPipelineError(
                        "invalid_decision",
                        "Evaluator callback must return an EvaluationDecision instance.",
                    )
                eval_decision = raw_decision
                if eval_decision.decision == DECISION_STOP:
                    stopping_reason = "evaluator_stop"
                else:
                    eval_requested_more = True
                    stopping_reason = "external_sources_disabled"

            final_qdrant_status = SourceStatus(
                source=SOURCE_QDRANT,
                status=qdrant_status.status,
                retrieved_count=qdrant_status.retrieved_count,
                added_count=len(deduped_qdrant),
                error_code=qdrant_status.error_code,
                error_message=qdrant_status.error_message,
            )
            all_statuses = (
                final_qdrant_status,
                SourceStatus(source=SOURCE_PUBMED, status="skipped", retrieved_count=0, added_count=0),
                SourceStatus(source=SOURCE_WEB_SEARCH, status="skipped", retrieved_count=0, added_count=0),
            )
            history = (
                RetrievalIteration(
                    iteration=1,
                    query=cleaned_query,
                    sources=all_statuses,
                    new_evidence_count=len(deduped_qdrant),
                    total_evidence_count=len(deduped_qdrant),
                    evaluation=eval_decision,
                ),
            )
            grouped = _group_by_source(deduped_qdrant)
            return RetrievalPipelineResult(
                original_query=cleaned_query,
                evidence=deduped_qdrant,
                evidence_by_source=grouped,
                total_evidence_count=len(deduped_qdrant),
                duplicate_count=dup_count,
                iterations_completed=1,
                history=history,
                source_statuses=all_statuses,
                stopping_reason=stopping_reason,
                evaluator_requested_more_evidence=eval_requested_more,
                metadata={
                    "qdrant_count": len(grouped[SOURCE_QDRANT]),
                    "pubmed_count": 0,
                    "web_search_count": 0,
                    "duplicates_removed": dup_count,
                    "notice": EVIDENCE_QUALITY_NOTICE,
                    "privacy_notice": PRIVACY_LIMITATION_NOTICE,
                },
            )

        # 3. Wrap evaluator so it inspects combined local + external evidence
        #    and so refined follow-up queries also pass privacy validation.
        wrapped_evaluator: EvidenceEvaluator | None = None
        if active_evaluator is not None:
            def _combined_evaluator(
                current_query: str,
                external_evidence: tuple[EvidenceItem, ...],
                iteration: int,
            ) -> EvaluationDecision:
                pub = [e for e in external_evidence if e.source_type == SOURCE_PUBMED]
                web = [e for e in external_evidence if e.source_type == SOURCE_WEB_SEARCH]
                combined, _ = _merge_and_deduplicate(pub, qdrant_items, web)
                decision = active_evaluator(current_query, combined, iteration)
                if (
                    isinstance(decision, EvaluationDecision)
                    and decision.decision == DECISION_NEED_MORE_EVIDENCE
                    and decision.next_query
                ):
                    try:
                        _check_privacy(decision.next_query, active_privacy_validator)
                    except RetrievalPipelineError as exc:
                        raise AdaptiveRetrievalError(exc.code, str(exc)) from exc
                return decision

            wrapped_evaluator = _combined_evaluator

        adaptive_config = AdaptiveRetrievalConfig(
            max_iterations=self.config.max_iterations,
            pubmed_retmax=self.config.pubmed_retmax,
            serper_num_results=self.config.serper_num_results,
            enable_pubmed=self.config.enable_pubmed,
            enable_serper=self.config.enable_serper,
            serper_allowed_domains=self.config.serper_allowed_domains,
            pubmed_mindate=self.config.pubmed_mindate,
            pubmed_maxdate=self.config.pubmed_maxdate,
            pubmed_sort=self.config.pubmed_sort,
        )
        retriever = AdaptiveRetriever(
            config=adaptive_config,
            pubmed_client=self._pubmed_client,
            serper_client=self._serper_client,
            evaluator=wrapped_evaluator,
        )

        try:
            external_result = retriever.retrieve(cleaned_query)
        except AdaptiveRetrievalError as exc:
            raise RetrievalPipelineError(exc.code, str(exc)) from exc

        pubmed_items = [
            e for e in external_result.evidence if e.source_type == SOURCE_PUBMED
        ]
        web_items = [
            e for e in external_result.evidence if e.source_type == SOURCE_WEB_SEARCH
        ]

        merged, merge_dups = _merge_and_deduplicate(
            pubmed_items,
            qdrant_items,
            web_items,
        )
        external_dups = int(external_result.metadata.get("duplicates_removed", 0))
        total_dups = external_dups + merge_dups

        grouped = _group_by_source(merged)
        final_qdrant_status = SourceStatus(
            source=SOURCE_QDRANT,
            status=qdrant_status.status,
            retrieved_count=qdrant_status.retrieved_count,
            added_count=len(grouped[SOURCE_QDRANT]),
            error_code=qdrant_status.error_code,
            error_message=qdrant_status.error_message,
        )

        source_statuses = (final_qdrant_status, *external_result.source_statuses)

        stopping_reason = external_result.stopping_reason
        if stopping_reason == "all_sources_failed" and qdrant_status.status == "ok":
            stopping_reason = "external_sources_failed"

        return RetrievalPipelineResult(
            original_query=cleaned_query,
            evidence=merged,
            evidence_by_source=grouped,
            total_evidence_count=len(merged),
            duplicate_count=total_dups,
            iterations_completed=external_result.iterations_completed,
            history=external_result.history,
            source_statuses=source_statuses,
            stopping_reason=stopping_reason,
            evaluator_requested_more_evidence=external_result.evaluator_requested_more_evidence,
            metadata={
                "qdrant_count": len(grouped[SOURCE_QDRANT]),
                "pubmed_count": len(grouped[SOURCE_PUBMED]),
                "web_search_count": len(grouped[SOURCE_WEB_SEARCH]),
                "duplicates_removed": total_dups,
                "max_iterations": self.config.max_iterations,
                "queries_executed": external_result.metadata.get("queries_executed", []),
                "notice": EVIDENCE_QUALITY_NOTICE,
                "privacy_notice": PRIVACY_LIMITATION_NOTICE,
            },
        )
