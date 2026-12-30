"""Five-agent CrewAI orchestrator integrated with MediBridge's retrieval pipeline.

Workflow when ``retrieval_pipeline`` is supplied:
    1. Clinical Text Clarifier structures the input concern and proposes a
       de-identified biomedical research query (unless the caller supplies
       ``research_query`` explicitly). Raw ``patient_context`` and raw patient
       messages are NEVER sent to PubMed or Serper.
    2. An explicit ``privacy_validator`` callback is required before any
       external retrieval (PubMed / Serper). Automated checks are documented as
       best-effort and cannot guarantee complete PHI detection.
    3. ``RetrievalPipeline`` (reusing Qdrant, PubMed, Serper, ``EvidenceItem``,
       and ``AdaptiveRetriever``) executes retrieval and invokes the
       downstream CrewAI agents on each iteration:
         - Symptom RAG Analyzer
         - Evidence-Based Scanner
         - Clinical Data Fusion
         - Adaptive Optimizer (returns structured STOP / NEED_MORE_EVIDENCE)
    4. Loop termination (STOP, max_iterations_reached, repeated_query,
       missing_follow_up_query, or all_sources_failed) is enforced by
       ``AdaptiveRetriever``.

When ``retrieval_pipeline`` is omitted (default), preserves the existing
backward-compatible five-task sequential CrewAI execution with
``retrieval_status="not_connected"`` and
``external_evidence_status="not_connected"``.
"""

from collections.abc import Callable, Sequence
from email.utils import parsedate_to_datetime
import json
import os
import re
import time
from typing import Any

from crewai import Crew, Process, Task

from .adaptive_retrieval import (
    DECISION_NEED_MORE_EVIDENCE,
    DECISION_STOP,
    EvaluationDecision,
)
from .agents import build_agents
from .config import get_model_config
from .evidence import EvidenceItem
from .retrieval_pipeline import (
    PRIVACY_LIMITATION_NOTICE,
    SOURCE_PUBMED,
    SOURCE_QDRANT,
    SOURCE_WEB_SEARCH,
    PrivacyValidator,
    RetrievalPipeline,
    RetrievalPipelineConfig,
    RetrievalPipelineError,
    RetrievalPipelineResult,
)

SAFETY_DISCLAIMER = (
    "Research prototype only. This response is not a diagnosis or "
    "medical prescription. For urgent or emergency symptoms, contact "
    "local emergency services or seek immediate medical care."
)

DEFAULT_MAX_PROVIDER_RETRIES = 1
HARD_CAP_PROVIDER_RETRIES = 2
DEFAULT_WORKFLOW_BUDGET_SECONDS = 150.0
MAX_RETRY_AFTER_WAIT_SECONDS = 20.0
_RETRY_STATUS_CODES: frozenset[int] = frozenset({429, 503, 504})


class ProviderReliabilityError(RuntimeError):
    """Sanitized exception for exhausted upstream LLM provider rate limits or overload."""

    def __init__(self, code: str, status_code: int, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code


def _extract_provider_status_code(exc: BaseException) -> int | None:
    for attr in ("code", "status_code"):
        raw = getattr(exc, attr, None)
        if isinstance(raw, int) and 400 <= raw <= 599:
            return raw
    response = getattr(exc, "response", None)
    raw_resp_status = getattr(response, "status_code", None)
    if isinstance(raw_resp_status, int) and 400 <= raw_resp_status <= 599:
        return raw_resp_status
    text = str(exc)
    if re.search(r"\b429\b|RESOURCE_EXHAUSTED|too many requests", text, re.IGNORECASE):
        return 429
    if re.search(r"\b503\b|SERVICE_UNAVAILABLE|overloaded", text, re.IGNORECASE):
        return 503
    if re.search(r"\b504\b|DEADLINE_EXCEEDED|gateway timeout", text, re.IGNORECASE):
        return 504
    return None


def parse_retry_after_seconds(exc: BaseException) -> float | None:
    """Extract Retry-After header seconds if present on the provider exception."""
    response = getattr(exc, "response", None)
    headers = getattr(response, "headers", None)
    if headers is None or not hasattr(headers, "get"):
        return None
    raw = headers.get("Retry-After") or headers.get("retry-after")
    if not isinstance(raw, str) or not raw.strip():
        return None
    cleaned = raw.strip()
    try:
        seconds = float(cleaned)
        return max(0.0, seconds)
    except ValueError:
        pass
    try:
        dt = parsedate_to_datetime(cleaned)
        return max(0.0, dt.timestamp() - time.time())
    except (TypeError, ValueError, OverflowError):
        return None


def _get_max_provider_retries() -> int:
    raw = os.getenv("MAX_PROVIDER_RETRIES", str(DEFAULT_MAX_PROVIDER_RETRIES)).strip()
    try:
        value = int(raw)
    except ValueError:
        return DEFAULT_MAX_PROVIDER_RETRIES
    return max(0, min(value, HARD_CAP_PROVIDER_RETRIES))


def _get_workflow_budget_seconds() -> float:
    raw = os.getenv("MAX_WORKFLOW_TIME_SECONDS", str(DEFAULT_WORKFLOW_BUDGET_SECONDS)).strip()
    try:
        value = float(raw)
    except ValueError:
        return DEFAULT_WORKFLOW_BUDGET_SECONDS
    return max(10.0, min(value, 175.0))


def _execute_with_bounded_retry(
    operation: Callable[[], Any],
    *,
    deadline: float,
    max_retries: int,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> tuple[Any, int]:
    """Run one CrewAI stage with bounded retries respecting Retry-After and time budget.

    Never switches models silently and never exposes raw provider payloads.
    """
    attempts = 0
    while True:
        try:
            return operation(), attempts
        except Exception as exc:
            status = _extract_provider_status_code(exc)
            if status not in _RETRY_STATUS_CODES:
                raise
            remaining = deadline - time.monotonic()
            if attempts >= max_retries or remaining <= 1.0:
                if status == 429:
                    raise ProviderReliabilityError(
                        "provider_rate_limited",
                        429,
                        "Research AI provider rate limit reached.",
                    ) from None
                raise ProviderReliabilityError(
                    "provider_unavailable",
                    503,
                    "Research AI provider is temporarily unavailable.",
                ) from None

            retry_after = parse_retry_after_seconds(exc)
            base_delay = retry_after if retry_after is not None else min(4.0 * (2**attempts), 12.0)
            wait_seconds = min(base_delay, MAX_RETRY_AFTER_WAIT_SECONDS, max(0.0, remaining - 1.0))
            if wait_seconds <= 0.0:
                if status == 429:
                    raise ProviderReliabilityError(
                        "provider_rate_limited",
                        429,
                        "Research AI provider rate limit reached.",
                    ) from None
                raise ProviderReliabilityError(
                    "provider_unavailable",
                    503,
                    "Research AI provider is temporarily unavailable.",
                ) from None
            attempts += 1
            sleep_fn(wait_seconds)

_JSON_BLOCK_PATTERN = re.compile(r"```(?:json)?\s*(\{.*?\})\s*```", re.DOTALL | re.IGNORECASE)
_QUERY_LINE_PATTERN = re.compile(r"^\s*RESEARCH_QUERY\s*:\s*(.+?)\s*$", re.IGNORECASE | re.MULTILINE)
_STATUS_LINE_PATTERN = re.compile(r"^\s*status\s*:\s*(STOP|NEED_MORE_EVIDENCE)\b", re.IGNORECASE | re.MULTILINE)
_REASON_LINE_PATTERN = re.compile(r"^\s*reason\s*:\s*(.+?)\s*$", re.IGNORECASE | re.MULTILINE)
_NEXT_QUERY_LINE_PATTERN = re.compile(r"^\s*next_query\s*:\s*(.+?)\s*$", re.IGNORECASE | re.MULTILINE)

# Best-effort identifier redaction patterns for API response sanitization.
# Automated regex checks cannot guarantee complete PHI detection.
_RESPONSE_PHI_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
    re.compile(r"\b\d{3}-\d{2}-\d{4}\b"),
    re.compile(r"(?<!\d)(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?){2}\d{4}(?!\d)"),
    re.compile(r"\b\d{8,}\b"),
    re.compile(
        r"\b(?:mrn|medical\s+record\s+number|dob|date\s+of\s+birth|patient\s+name|"
        r"patient\s+id|ssn|aadhaar|passport)\s*[:=#-]\s*[^\s,;]+",
        re.IGNORECASE,
    ),
)
_MIN_CONTEXT_LITERAL_LEN = 4
_MIN_RAW_MESSAGE_ECHO_LEN = 12


def _collect_patient_context_literals(value: Any, *, _depth: int = 0) -> list[str]:
    """Recursively collect non-trivial string values from patient_context."""
    if _depth > 8:
        return []
    collected: list[str] = []
    if isinstance(value, str):
        cleaned = value.strip()
        if len(cleaned) >= _MIN_CONTEXT_LITERAL_LEN:
            collected.append(cleaned)
    elif isinstance(value, dict):
        for item in value.values():
            collected.extend(_collect_patient_context_literals(item, _depth=_depth + 1))
    elif isinstance(value, (list, tuple, set)):
        for item in value:
            collected.extend(_collect_patient_context_literals(item, _depth=_depth + 1))
    # Longest-first avoids partial redaction artifacts when values overlap.
    unique = {s.lower(): s for s in collected}
    return sorted(unique.values(), key=len, reverse=True)


def _contains_context_literal(text: str, sensitive_literals: Sequence[str]) -> bool:
    if not text or not sensitive_literals:
        return False
    lowered = text.lower()
    return any(lit.lower() in lowered for lit in sensitive_literals)


def _sanitize_output_text(
    text: str,
    *,
    sensitive_literals: Sequence[str],
    raw_message: str,
) -> str:
    """Redact raw patient_context values, verbatim raw message echoes, and obvious IDs."""
    if not isinstance(text, str) or not text:
        return text

    sanitized = text
    for literal in sensitive_literals:
        sanitized = re.sub(re.escape(literal), "[REDACTED]", sanitized, flags=re.IGNORECASE)

    cleaned_msg = raw_message.strip() if isinstance(raw_message, str) else ""
    if len(cleaned_msg) >= _MIN_RAW_MESSAGE_ECHO_LEN:
        sanitized = re.sub(
            re.escape(cleaned_msg),
            "[RAW_MESSAGE_REDACTED]",
            sanitized,
            flags=re.IGNORECASE,
        )

    for pattern in _RESPONSE_PHI_PATTERNS:
        sanitized = pattern.sub("[REDACTED]", sanitized)

    return sanitized


def _sanitize_agent_outputs(
    outputs: dict[str, str],
    *,
    sensitive_literals: Sequence[str],
    raw_message: str,
) -> dict[str, str]:
    return {
        key: _sanitize_output_text(
            val,
            sensitive_literals=sensitive_literals,
            raw_message=raw_message,
        )
        for key, val in outputs.items()
    }


def _extract_json_object(raw_text: str) -> dict[str, Any] | None:
    if not isinstance(raw_text, str) or not raw_text.strip():
        return None
    text = raw_text.strip()
    candidates = [text]
    for match in _JSON_BLOCK_PATTERN.finditer(text):
        candidates.insert(0, match.group(1).strip())

    for candidate in candidates:
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, dict):
                return parsed
        except (ValueError, TypeError):
            continue
    return None


def _extract_research_query(
    clarifier_output: str,
    explicit_research_query: str | None,
) -> str | None:
    if explicit_research_query is not None:
        if isinstance(explicit_research_query, str) and explicit_research_query.strip():
            return explicit_research_query.strip()
        return None

    parsed_json = _extract_json_object(clarifier_output)
    if parsed_json:
        for key in ("research_query", "deidentified_query", "query"):
            val = parsed_json.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()

    match = _QUERY_LINE_PATTERN.search(clarifier_output or "")
    if match:
        candidate = match.group(1).strip().strip('"').strip("'")
        if candidate and candidate.lower() not in {"none", "n/a", "null"}:
            return candidate

    return None


def _parse_optimizer_decision(raw_output: str) -> tuple[EvaluationDecision, bool]:
    """Parse Adaptive Optimizer output into a validated EvaluationDecision.

    Returns ``(decision, parsed_ok)``. Malformed outputs fall back safely to
    ``STOP`` rather than crashing or causing unbounded retrieval loops.
    """
    if not isinstance(raw_output, str) or not raw_output.strip():
        return (
            EvaluationDecision(
                decision=DECISION_STOP,
                reason="Adaptive Optimizer returned empty output; stopped safely.",
            ),
            False,
        )

    parsed_json = _extract_json_object(raw_output)
    if parsed_json is not None:
        raw_status = parsed_json.get("status") or parsed_json.get("decision")
        if isinstance(raw_status, str):
            normalized_status = raw_status.strip().upper()
            if normalized_status in {DECISION_STOP, DECISION_NEED_MORE_EVIDENCE}:
                raw_reason = parsed_json.get("reason", "")
                reason = raw_reason.strip() if isinstance(raw_reason, str) else ""
                raw_next = parsed_json.get("next_query")
                next_query = (
                    raw_next.strip()
                    if isinstance(raw_next, str)
                    and raw_next.strip()
                    and raw_next.strip().lower() not in {"none", "null", "n/a"}
                    else None
                )
                return (
                    EvaluationDecision(
                        decision=normalized_status,
                        reason=reason,
                        next_query=next_query,
                    ),
                    True,
                )

    status_match = _STATUS_LINE_PATTERN.search(raw_output)
    if status_match:
        status = status_match.group(1).upper()
        reason_match = _REASON_LINE_PATTERN.search(raw_output)
        reason = reason_match.group(1).strip() if reason_match else ""
        next_q_match = _NEXT_QUERY_LINE_PATTERN.search(raw_output)
        next_query = None
        if next_q_match:
            candidate = next_q_match.group(1).strip().strip('"').strip("'")
            if candidate and candidate.lower() not in {"none", "null", "n/a"}:
                next_query = candidate
        return (
            EvaluationDecision(
                decision=status,
                reason=reason,
                next_query=next_query,
            ),
            True,
        )

    return (
        EvaluationDecision(
            decision=DECISION_STOP,
            reason="Adaptive Optimizer output was malformed; stopped safely.",
        ),
        False,
    )


def _format_citations(evidence: Sequence[EvidenceItem]) -> list[dict[str, Any]]:
    citations: list[dict[str, Any]] = []
    for item in evidence:
        citations.append(
            {
                "evidence_id": item.evidence_id,
                "source_type": item.source_type,
                "source_name": item.source_name,
                "title": item.title,
                "pmid": item.pmid,
                "doi": item.doi,
                "url": item.url,
                "document_name": item.metadata.get("document_name"),
                "page_number": item.metadata.get("page_number"),
                "publication_date": item.publication_date,
                "journal": item.journal,
                "peer_reviewed": item.peer_reviewed,
                "clinically_validated": item.clinically_validated,
            }
        )
    return citations


def _format_evidence_contexts(
    evidence: Sequence[EvidenceItem],
    note: str | None = None,
) -> tuple[str, str]:
    if not evidence:
        empty_msg = note or "No biomedical evidence items were retrieved."
        return empty_msg, empty_msg

    rag_lines: list[str] = []
    quality_lines: list[str] = []

    for index, item in enumerate(evidence, start=1):
        identifiers: list[str] = [f"id={item.evidence_id}"]
        if item.pmid:
            identifiers.append(f"PMID={item.pmid}")
        if item.doi:
            identifiers.append(f"DOI={item.doi}")
        if item.metadata.get("document_name"):
            page = item.metadata.get("page_number")
            doc_ref = f"doc={item.metadata['document_name']}"
            if page:
                doc_ref = f"{doc_ref} p.{page}"
            identifiers.append(doc_ref)
        if item.url:
            identifiers.append(f"url={item.url}")

        peer_label = (
            "yes (explicitly verified)"
            if item.peer_reviewed is True
            else "no (unverified web source)"
            if item.peer_reviewed is False
            else "not automatically assumed peer-reviewed"
        )
        validation_label = (
            "clinically_validated" if item.clinically_validated else "not_clinically_validated"
        )
        header = (
            f"[{index}] source_type={item.source_type} | source={item.source_name} | "
            f"{', '.join(identifiers)} | peer_reviewed={peer_label} | {validation_label}"
        )
        excerpt = item.content[:1200] if item.content else "(no abstract/text available)"
        rag_lines.append(f"{header}\nTitle: {item.title}\nContent: {excerpt}")
        quality_lines.append(
            f"{header}\nTitle: {item.title} | date={item.publication_date or 'unknown'} | "
            f"journal={item.journal or 'unknown'}"
        )

    if note:
        quality_lines.insert(0, f"Retrieval note: {note}")

    quality_lines.append(
        "Limitations: PubMed records are not automatically assumed peer-reviewed. "
        "Local Qdrant documents depend on corpus curation. External web search results "
        "are unverified and not clinically validated."
    )
    return "\n\n".join(rag_lines), "\n\n".join(quality_lines)


def _derive_status_labels(
    source_statuses: Sequence[Any],
    *,
    default_local: str = "not_connected",
    default_external: str = "not_connected",
) -> tuple[str, str]:
    by_source = {getattr(s, "source", ""): getattr(s, "status", "") for s in source_statuses}

    q_status = by_source.get(SOURCE_QDRANT)
    if q_status is None:
        retrieval_status = default_local
    elif q_status == "skipped":
        retrieval_status = "disabled"
    else:
        retrieval_status = q_status

    ext_states = [
        by_source[src]
        for src in (SOURCE_PUBMED, SOURCE_WEB_SEARCH)
        if src in by_source and by_source[src] != "skipped"
    ]
    if not ext_states:
        external_status = (
            "disabled" if (SOURCE_PUBMED in by_source or SOURCE_WEB_SEARCH in by_source) else default_external
        )
    elif all(state == "ok" for state in ext_states):
        external_status = "ok"
    elif any(state == "ok" for state in ext_states):
        external_status = "partial"
    elif all(state == "failed" for state in ext_states):
        external_status = "failed"
    else:
        external_status = "empty"

    return retrieval_status, external_status


def _run_legacy_sequential(
    agents: dict[str, Any],
    message: str,
    patient_context: dict,
    retrieved_context: str,
    evidence_context: str,
) -> dict:
    inputs = {
        "patient_message": message,
        "patient_context": patient_context,
        "retrieved_context": retrieved_context,
        "evidence_context": evidence_context,
    }

    clarify = Task(
        description=(
            "Clarify the following patient concern without adding facts. "
            "List any clinically relevant missing information. "
            "Do NOT repeat verbatim raw patient_context values, personal names, "
            "IDs, contact details, or dates of birth in your output.\n"
            "Patient concern: {patient_message}\n"
            "Patient context (unverified input): {patient_context}"
        ),
        expected_output=(
            "A de-identified structured summary of clinically relevant facts, "
            "followed by missing questions and any ambiguity."
        ),
        agent=agents["clarifier"],
    )
    analyze = Task(
        description=(
            "Analyze the clarified concern using only the supplied biomedical "
            "retrieval context.\nConcern: {patient_message}\n"
            "Retrieval context: {retrieved_context}\n"
            "Clarification output: use the preceding task result."
        ),
        expected_output=(
            "A cautious evidence-grounded analysis, with unsupported points "
            "and missing evidence clearly identified."
        ),
        agent=agents["rag_analyzer"],
        context=[clarify],
    )
    scan = Task(
        description=(
            "Review the analysis and the evidence context for quality, "
            "relevance, source limitations and contradictions.\n"
            "Evidence context: {evidence_context}"
        ),
        expected_output=(
            "An evidence-quality review that does not invent sources, dates, "
            "citations or retrieval activity."
        ),
        agent=agents["evidence_scanner"],
        context=[clarify, analyze],
    )
    fuse = Task(
        description=(
            "Synthesize the previous outputs into a patient-friendly summary. "
            "Separate evidence-supported information, uncertainty, and "
            "appropriate next steps. Do not diagnose or prescribe."
        ),
        expected_output=(
            "A concise decision-support response with evidence limitations "
            "and a clear reminder to consult a qualified clinician."
        ),
        agent=agents["data_fusion"],
        context=[clarify, analyze, scan],
    )
    optimize = Task(
        description=(
            "Evaluate whether the fused response has adequate evidence and "
            "clarity. Return: status (STOP or NEED_MORE_EVIDENCE), reason, "
            "missing evidence, and recommended next action. Do not claim a "
            "new retrieval pass has already happened."
        ),
        expected_output=(
            "A structured quality-control decision with status, reason, "
            "missing evidence, and recommended next action."
        ),
        agent=agents["adaptive_optimizer"],
        context=[clarify, analyze, scan, fuse],
    )

    crew = Crew(
        agents=list(agents.values()),
        tasks=[clarify, analyze, scan, fuse, optimize],
        process=Process.sequential,
        verbose=False,
    )
    result = crew.kickoff(inputs=inputs)
    sensitive_literals = _collect_patient_context_literals(patient_context)
    agent_outputs = _sanitize_agent_outputs(
        {
            "clinical_text_clarifier": str(clarify.output.raw) if clarify.output else "",
            "symptom_rag_analyzer": str(analyze.output.raw) if analyze.output else "",
            "evidence_based_scanner": str(scan.output.raw) if scan.output else "",
            "clinical_data_fusion": str(fuse.output.raw) if fuse.output else "",
            "adaptive_optimizer": str(optimize.output.raw) if optimize.output else "",
        },
        sensitive_literals=sensitive_literals,
        raw_message=message,
    )

    return {
        "answer": _sanitize_output_text(
            str(fuse.output.raw if fuse.output else result),
            sensitive_literals=sensitive_literals,
            raw_message=message,
        ),
        "agent_outputs": agent_outputs,
        "retrieval_status": "not_connected",
        "external_evidence_status": "not_connected",
        "disclaimer": SAFETY_DISCLAIMER,
    }


def _run_downstream_agents(
    agents: dict[str, Any],
    *,
    message: str,
    clarified_text: str,
    retrieved_context: str,
    evidence_context: str,
    iteration: int,
    max_iterations: int,
) -> tuple[dict[str, str], EvaluationDecision, bool]:
    inputs = {
        "patient_message": message,
        "clarified_summary": clarified_text,
        "retrieved_context": retrieved_context,
        "evidence_context": evidence_context,
        "iteration": iteration,
        "max_iterations": max_iterations,
    }

    analyze = Task(
        description=(
            "Analyze the clarified concern using only the supplied biomedical "
            "evidence context. Clearly separate retrieved facts from "
            "model-generated interpretation and never fabricate citations.\n"
            "Clarified concern: {clarified_summary}\n"
            "Retrieved evidence context:\n{retrieved_context}"
        ),
        expected_output=(
            "A cautious evidence-grounded analysis clearly separating retrieved "
            "facts, citations/identifiers, interpretation, and missing evidence."
        ),
        agent=agents["rag_analyzer"],
    )
    scan = Task(
        description=(
            "Review the analysis and evidence context for quality, source "
            "reliability, relevance, contradictions, and limitations. "
            "Distinguish PubMed records, local Qdrant documents, and unverified "
            "web search results. Do not assume every PubMed record is peer-reviewed.\n"
            "Evidence quality context:\n{evidence_context}"
        ),
        expected_output=(
            "An evidence-quality assessment distinguishing source types without "
            "inventing citations, peer-review status, or dates."
        ),
        agent=agents["evidence_scanner"],
        context=[analyze],
    )
    fuse = Task(
        description=(
            "Synthesize the clarified concern, analysis, and evidence-quality "
            "review into a patient-friendly decision-support summary. Include "
            "available citations/identifiers, preserve uncertainty, contradictions, "
            "and limitations. Do not diagnose or prescribe.\n"
            "Clarified concern: {clarified_summary}"
        ),
        expected_output=(
            "A concise decision-support response with traceable evidence sources, "
            "uncertainty, limitations, and a reminder to consult a clinician."
        ),
        agent=agents["data_fusion"],
        context=[analyze, scan],
    )
    optimize = Task(
        description=(
            "Evaluate evidence coverage for iteration {iteration} of {max_iterations}. "
            "Return JSON ONLY with keys: status ('STOP' or 'NEED_MORE_EVIDENCE'), "
            "reason, missing_evidence, and next_query (a short de-identified "
            "biomedical research query or null). Never include patient identifiers."
        ),
        expected_output=(
            'JSON object: {"status": "STOP"|"NEED_MORE_EVIDENCE", '
            '"reason": "...", "missing_evidence": "...", "next_query": "..."|null}'
        ),
        agent=agents["adaptive_optimizer"],
        context=[analyze, scan, fuse],
    )

    crew = Crew(
        agents=[
            agents["rag_analyzer"],
            agents["evidence_scanner"],
            agents["data_fusion"],
            agents["adaptive_optimizer"],
        ],
        tasks=[analyze, scan, fuse, optimize],
        process=Process.sequential,
        verbose=False,
    )
    result = crew.kickoff(inputs=inputs)

    raw_optimize = str(optimize.output.raw) if optimize.output else ""
    decision, parsed_ok = _parse_optimizer_decision(raw_optimize)
    outputs = {
        "symptom_rag_analyzer": str(analyze.output.raw) if analyze.output else "",
        "evidence_based_scanner": str(scan.output.raw) if scan.output else "",
        "clinical_data_fusion": str(fuse.output.raw if fuse.output else result),
        "adaptive_optimizer": raw_optimize,
    }
    return outputs, decision, parsed_ok


def run_clinical_support(
    message: str,
    patient_context: dict,
    retrieved_context: str = "No biomedical retrieval has been connected yet.",
    evidence_context: str = "No external evidence search has been connected yet.",
    *,
    retrieval_pipeline: RetrievalPipeline | None = None,
    privacy_validator: PrivacyValidator | None = None,
    research_query: str | None = None,
) -> dict:
    """Execute the five-agent clinical decision-support workflow.

    When ``retrieval_pipeline`` is omitted, runs the backward-compatible
    sequential workflow without external retrieval. When supplied, integrates
    Qdrant, PubMed, and Serper through ``RetrievalPipeline`` and connects the
    Adaptive Optimizer agent to ``AdaptiveRetriever`` via the evaluator callback.
    """
    if not isinstance(message, str) or not message.strip():
        raise ValueError("message must not be empty")
    if not isinstance(patient_context, dict):
        raise ValueError("patient_context must be a dict")

    cleaned_message = message.strip()
    agents = build_agents(get_model_config())

    if retrieval_pipeline is None:
        return _run_legacy_sequential(
            agents=agents,
            message=cleaned_message,
            patient_context=patient_context,
            retrieved_context=retrieved_context,
            evidence_context=evidence_context,
        )

    # Stage 1: Run Clinical Text Clarifier to structure concern and propose
    # a de-identified biomedical research query.
    request_start = time.perf_counter()
    max_provider_retries = _get_max_provider_retries()
    workflow_deadline = time.monotonic() + _get_workflow_budget_seconds()
    provider_retry_count = 0
    clarifier_start = time.perf_counter()
    sensitive_literals = _collect_patient_context_literals(patient_context)
    clarify_task = Task(
        description=(
            "Clarify the following patient concern without adding facts. "
            "Identify missing or ambiguous information. Do NOT repeat verbatim "
            "raw patient_context values, exact raw messages, personal names, "
            "DOBs, MRNs, contact details, or identifiers in your summary. "
            "End with a single line formatted exactly as "
            "`RESEARCH_QUERY: <short de-identified biomedical query>`.\n"
            "Patient concern: {patient_message}\n"
            "Patient context (unverified input): {patient_context}"
        ),
        expected_output=(
            "A de-identified structured summary of clinically relevant facts, "
            "missing/ambiguous questions, and a single de-identified RESEARCH_QUERY line."
        ),
        agent=agents["clarifier"],
    )
    clarify_crew = Crew(
        agents=[agents["clarifier"]],
        tasks=[clarify_task],
        process=Process.sequential,
        verbose=False,
    )
    clarify_raw, clarify_retries = _execute_with_bounded_retry(
        lambda: clarify_crew.kickoff(
            inputs={
                "patient_message": cleaned_message,
                "patient_context": patient_context,
            }
        ),
        deadline=workflow_deadline,
        max_retries=max_provider_retries,
    )
    provider_retry_count += clarify_retries
    clarifier_ms = round((time.perf_counter() - clarifier_start) * 1000, 1)
    raw_clarifier_text = str(clarify_task.output.raw if clarify_task.output else clarify_raw)
    candidate_query = _extract_research_query(raw_clarifier_text, research_query)
    # Sanitize Clarifier output before passing to downstream agents or returning via HTTP.
    clarifier_text = _sanitize_output_text(
        raw_clarifier_text,
        sensitive_literals=sensitive_literals,
        raw_message=cleaned_message,
    )
    pipeline_cfg = getattr(retrieval_pipeline, "config", RetrievalPipelineConfig())
    external_enabled = bool(pipeline_cfg.enable_pubmed or pipeline_cfg.enable_serper)
    effective_validator = (
        privacy_validator
        if privacy_validator is not None
        else getattr(retrieval_pipeline, "_privacy_validator", None)
    )

    # Fail-safe privacy gate before any external retrieval.
    retrieval_error_note: str | None = None
    forced_retrieval_status: str | None = None
    forced_external_status: str | None = None
    active_pipeline = retrieval_pipeline

    if not candidate_query:
        retrieval_error_note = (
            "No safe de-identified research query was produced; retrieval skipped."
        )
        forced_retrieval_status = "skipped_no_safe_query"
        forced_external_status = "skipped_no_safe_query"
    elif external_enabled and _contains_context_literal(candidate_query, sensitive_literals):
        retrieval_error_note = (
            "Query rejected because it contained raw patient_context content."
        )
        forced_retrieval_status = "blocked_privacy"
        forced_external_status = "blocked_privacy"
        candidate_query = None
    elif external_enabled and effective_validator is None:
        retrieval_error_note = (
            "External retrieval blocked because no explicit privacy_validator "
            "was configured."
        )
        forced_external_status = "blocked_privacy_validator_required"
        if pipeline_cfg.enable_qdrant:
            # Allow local-only Qdrant retrieval without sending anything externally.
            active_pipeline = RetrievalPipeline(
                config=RetrievalPipelineConfig(
                    enable_qdrant=True,
                    enable_pubmed=False,
                    enable_serper=False,
                    qdrant_limit=pipeline_cfg.qdrant_limit,
                    qdrant_filters=pipeline_cfg.qdrant_filters,
                    qdrant_score_threshold=pipeline_cfg.qdrant_score_threshold,
                    max_iterations=1,
                ),
                embedder=getattr(retrieval_pipeline, "_embedder", None),
                vector_store=getattr(retrieval_pipeline, "_vector_store", None),
            )
        else:
            forced_retrieval_status = "disabled"

    # Stage 2 & 3: Coordinated retrieval + downstream agents via evaluator callback.
    latest_downstream: dict[str, str] = {}
    downstream_timings_ms: list[float] = []
    optimizer_parse_ok = True
    retrieval_result: RetrievalPipelineResult | None = None
    max_iterations = int(getattr(active_pipeline.config, "max_iterations", 1))

    def _agent_evaluator(
        current_query: str,
        evidence: tuple[EvidenceItem, ...],
        iteration: int,
    ) -> EvaluationDecision:
        nonlocal latest_downstream, optimizer_parse_ok, provider_retry_count
        rag_ctx, ev_ctx = _format_evidence_contexts(
            evidence,
            note=retrieval_error_note,
        )
        downstream_start = time.perf_counter()
        (downstream_outputs, decision, parsed_ok), stage_retries = _execute_with_bounded_retry(
            lambda: _run_downstream_agents(
                agents,
                message=cleaned_message,
                clarified_text=clarifier_text,
                retrieved_context=rag_ctx,
                evidence_context=ev_ctx,
                iteration=iteration,
                max_iterations=max_iterations,
            ),
            deadline=workflow_deadline,
            max_retries=max_provider_retries,
        )
        provider_retry_count += stage_retries
        downstream_timings_ms.append(round((time.perf_counter() - downstream_start) * 1000, 1))
        latest_downstream = downstream_outputs
        optimizer_parse_ok = parsed_ok
        return decision

    stopping_reason = "blocked_privacy" if forced_external_status == "blocked_privacy" else "skipped"
    if candidate_query and not (
        external_enabled and effective_validator is None and not pipeline_cfg.enable_qdrant
    ):
        try:
            retrieval_result = active_pipeline.retrieve(
                candidate_query,
                evaluator=_agent_evaluator,
                privacy_validator=effective_validator,
            )
            stopping_reason = retrieval_result.stopping_reason
        except RetrievalPipelineError as exc:
            cause: BaseException | None = exc
            while cause is not None:
                if isinstance(cause, ProviderReliabilityError):
                    raise cause from None
                cause = cause.__cause__
            stopping_reason = exc.code
            if exc.code == "privacy_check_rejected":
                forced_retrieval_status = "blocked_privacy"
                forced_external_status = "blocked_privacy"
                retrieval_error_note = (
                    "Query rejected by privacy validation before external retrieval."
                )
            else:
                forced_retrieval_status = "failed"
                forced_external_status = "failed"
                retrieval_error_note = "Evidence retrieval could not be completed safely."
        except ProviderReliabilityError:
            raise
        except Exception:
            stopping_reason = "retrieval_failed"
            forced_retrieval_status = "failed"
            forced_external_status = "failed"
            retrieval_error_note = "Evidence retrieval encountered an unexpected error."

    # If retrieval skipped or all sources failed before invoking the evaluator,
    # run the downstream agents once with transparent limitation context.
    if not latest_downstream:
        evidence_for_fallback = retrieval_result.evidence if retrieval_result else ()
        rag_ctx, ev_ctx = _format_evidence_contexts(
            evidence_for_fallback,
            note=retrieval_error_note or "Evidence retrieval returned no usable source responses.",
        )
        downstream_start = time.perf_counter()
        (latest_downstream, _, optimizer_parse_ok), fallback_retries = _execute_with_bounded_retry(
            lambda: _run_downstream_agents(
                agents,
                message=cleaned_message,
                clarified_text=clarifier_text,
                retrieved_context=rag_ctx,
                evidence_context=ev_ctx,
                iteration=1,
                max_iterations=max_iterations,
            ),
            deadline=workflow_deadline,
            max_retries=max_provider_retries,
        )
        provider_retry_count += fallback_retries
        downstream_timings_ms.append(round((time.perf_counter() - downstream_start) * 1000, 1))

    if retrieval_result is not None:
        local_label, external_label = _derive_status_labels(
            retrieval_result.source_statuses
        )
        retrieval_status = forced_retrieval_status or local_label
        external_status = forced_external_status or external_label
        evidence_items = retrieval_result.evidence
        evidence_by_source = {
            src: [item.to_dict() for item in items]
            for src, items in retrieval_result.evidence_by_source.items()
        }
        source_statuses = [s.to_dict() for s in retrieval_result.source_statuses]
        iterations_completed = retrieval_result.iterations_completed
        duplicate_count = retrieval_result.duplicate_count
        retrieval_meta = dict(retrieval_result.metadata)
    else:
        retrieval_status = forced_retrieval_status or "failed"
        external_status = forced_external_status or "failed"
        evidence_items = ()
        evidence_by_source = {
            SOURCE_QDRANT: [],
            SOURCE_PUBMED: [],
            SOURCE_WEB_SEARCH: [],
        }
        source_statuses = []
        iterations_completed = 0
        duplicate_count = 0
        retrieval_meta = {"privacy_notice": PRIVACY_LIMITATION_NOTICE}

    retrieval_meta["optimizer_output_parsed"] = optimizer_parse_ok
    retrieval_meta["provider_retries"] = provider_retry_count
    retrieval_meta["timings_ms"] = {
        "clarifier": clarifier_ms,
        "downstream_iterations": downstream_timings_ms,
        "total": round((time.perf_counter() - request_start) * 1000, 1),
    }
    if retrieval_error_note:
        retrieval_meta["note"] = retrieval_error_note

    sanitized_agent_outputs = _sanitize_agent_outputs(
        {
            "clinical_text_clarifier": clarifier_text,
            "symptom_rag_analyzer": latest_downstream.get("symptom_rag_analyzer", ""),
            "evidence_based_scanner": latest_downstream.get("evidence_based_scanner", ""),
            "clinical_data_fusion": latest_downstream.get("clinical_data_fusion", ""),
            "adaptive_optimizer": latest_downstream.get("adaptive_optimizer", ""),
        },
        sensitive_literals=sensitive_literals,
        raw_message=cleaned_message,
    )

    return {
        "answer": sanitized_agent_outputs["clinical_data_fusion"],
        "agent_outputs": sanitized_agent_outputs,
        "retrieval_status": retrieval_status,
        "external_evidence_status": external_status,
        "evidence": [item.to_dict() for item in evidence_items],
        "evidence_by_source": evidence_by_source,
        "citations": _format_citations(evidence_items),
        "source_statuses": source_statuses,
        "iterations_completed": iterations_completed,
        "duplicate_count": duplicate_count,
        "stopping_reason": stopping_reason,
        "retrieval_metadata": retrieval_meta,
        "disclaimer": SAFETY_DISCLAIMER,
    }
