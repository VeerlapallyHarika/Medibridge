import hmac
import inspect
import json
import logging
import os
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from ai_service.orchestrator import (
    ProviderReliabilityError,
    _collect_patient_context_literals,
    _sanitize_agent_outputs,
    _sanitize_output_text,
    run_clinical_support,
)
from ai_service.retrieval_pipeline import (
    PrivacyCheckResult,
    RetrievalPipeline,
    RetrievalPipelineConfig,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)

logger = logging.getLogger("medibridge.ai_service")

_SECRET_ENV_VARS: tuple[str, ...] = (
    "GEMINI_API_KEY",
    "CLARIFIER_API_KEY",
    "RAG_ANALYZER_API_KEY",
    "EVIDENCE_SCANNER_API_KEY",
    "DATA_FUSION_API_KEY",
    "ADAPTIVE_OPTIMIZER_API_KEY",
    "SERPER_API_KEY",
    "NCBI_API_KEY",
    "QDRANT_API_KEY",
    "HF_TOKEN",
    "AI_INTERNAL_TOKEN",
)
_URL_SECRET_PATTERN = re.compile(
    r"([?&](?:api_key|key|token|access_token)=)[^&\s'\"]+",
    re.IGNORECASE,
)
_BEARER_PATTERN = re.compile(r"(Bearer\s+)[A-Za-z0-9._\-]+", re.IGNORECASE)
_GOOGLE_KEY_PATTERN = re.compile(r"\bAIza[0-9A-Za-z_\-]{20,}\b")
_PROVIDER_STATUS_PATTERN = re.compile(r"\b(4\d{2}|5\d{2})\b")
_PROVIDER_NOISY_LOGGERS: tuple[str, ...] = ("crewai", "google_genai", "root")


def sanitize_log_text(text: str) -> str:
    """Redact API keys, tokens, and URL credentials from a log message."""
    if not text:
        return text

    sanitized = text
    for env_name in _SECRET_ENV_VARS:
        secret = os.getenv(env_name, "").strip()
        if len(secret) >= 6 and secret in sanitized:
            sanitized = sanitized.replace(secret, "[REDACTED]")

    sanitized = _URL_SECRET_PATTERN.sub(r"\1[REDACTED]", sanitized)
    sanitized = _BEARER_PATTERN.sub(r"\1[REDACTED]", sanitized)
    sanitized = _GOOGLE_KEY_PATTERN.sub("[REDACTED]", sanitized)
    return sanitized


class SanitizingLogFilter(logging.Filter):
    """Sanitize secrets and verbose provider error payloads without dropping logs."""

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            rendered = record.getMessage()
        except Exception:
            rendered = str(record.msg)

        lower_name = (record.name or "").lower()
        is_provider_error = record.levelno >= logging.ERROR and (
            lower_name == "root"
            or any(lower_name.startswith(prefix) for prefix in _PROVIDER_NOISY_LOGGERS)
        )

        if is_provider_error and (
            "api error" in rendered.lower()
            or "error executing listener" in rendered.lower()
            or "generatecontent" in rendered.lower()
            or ("{" in rendered and "}" in rendered)
        ):
            status_match = _PROVIDER_STATUS_PATTERN.search(rendered)
            status_info = f"status={status_match.group(1)}" if status_match else "status=unknown"
            record.msg = f"Provider request failed ({status_info}; details redacted)."
            record.args = ()
            record.exc_info = None
            record.exc_text = None
            return True

        sanitized = sanitize_log_text(rendered)
        if sanitized != rendered:
            record.msg = sanitized
            record.args = ()
        if record.exc_info is not None:
            record.exc_text = None
            record.exc_info = None
        return True


def install_sanitizing_log_filter() -> SanitizingLogFilter:
    """Attach SanitizingLogFilter to all root logging handlers once."""
    root_logger = logging.getLogger()
    for existing in root_logger.filters:
        if isinstance(existing, SanitizingLogFilter):
            return existing
    log_filter = SanitizingLogFilter()
    root_logger.addFilter(log_filter)
    for handler in root_logger.handlers:
        if not any(isinstance(f, SanitizingLogFilter) for f in handler.filters):
            handler.addFilter(log_filter)
    return log_filter


install_sanitizing_log_filter()

# Best-effort regex checks only. Automated patterns CANNOT guarantee complete
# PHI detection; callers remain responsible for submitting de-identified queries.
_PHI_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
    re.compile(r"\b\d{3}-\d{2}-\d{4}\b"),  # SSN-like
    re.compile(r"(?<!\d)(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?){2}\d{4}(?!\d)"),
    re.compile(r"\b\d{8,}\b"),  # Long numeric IDs / MRNs
    re.compile(
        r"\b(?:mrn|medical\s+record\s+number|dob|date\s+of\s+birth|patient\s+name|"
        r"patient\s+id|ssn|aadhaar|passport)\s*[:=#-]",
        re.IGNORECASE,
    ),
)

_PIPELINE_LOCK = threading.Lock()
_DEFAULT_PIPELINE: RetrievalPipeline | None = None


def default_privacy_validator(query: str) -> PrivacyCheckResult:
    """Best-effort privacy check before external PubMed/Serper retrieval.

    IMPORTANT: Automated pattern checks cannot guarantee complete PHI
    detection. Callers must only submit de-identified biomedical queries.
    """
    if not isinstance(query, str) or not query.strip():
        return PrivacyCheckResult(allowed=False, reason="empty_query")

    for pattern in _PHI_PATTERNS:
        if pattern.search(query):
            return PrivacyCheckResult(allowed=False, reason="potential_identifier_detected")

    return PrivacyCheckResult(allowed=True)


PRIVACY_VALIDATOR = default_privacy_validator


def get_max_retrieval_iterations() -> int:
    """Read MAX_RETRIEVAL_ITERATIONS (default 1, allowed 1..10)."""
    raw = os.getenv("MAX_RETRIEVAL_ITERATIONS", "1").strip()
    try:
        value = int(raw)
    except ValueError:
        logger.warning("Invalid MAX_RETRIEVAL_ITERATIONS value; defaulting to 1.")
        return 1
    if value < 1 or value > 10:
        logger.warning("Out-of-range MAX_RETRIEVAL_ITERATIONS value; defaulting to 1.")
        return 1
    return value


def is_internal_token_authorized(headers: object) -> bool:
    """Verify optional X-Internal-Token header using constant-time comparison.

    When AI_INTERNAL_TOKEN is unset or blank, local development requests are
    allowed without a token. Neither the configured token nor the supplied
    header value is ever logged.
    """
    expected = os.getenv("AI_INTERNAL_TOKEN", "").strip()
    if not expected:
        return True
    getter = getattr(headers, "get", None)
    if getter is None:
        return False
    provided = getter("X-Internal-Token")
    if not isinstance(provided, str) or not provided.strip():
        return False
    return hmac.compare_digest(provided.strip(), expected)


def warmup_embedding_model_if_enabled() -> None:
    """Optionally pre-load the biomedical embedding model without failing startup."""
    flag = os.getenv("AI_WARMUP_EMBEDDINGS", "false").strip().lower()
    if flag not in {"1", "true", "yes"}:
        return
    try:
        from ai_service.embeddings import get_default_embedder

        embedder = get_default_embedder()
        embedder.embed_texts(["warmup"])
        logger.info("Embedding model warmed up successfully.")
    except Exception as exc:
        logger.warning(
            "Optional embedding warmup skipped (%s).",
            type(exc).__name__,
        )


def build_retrieval_pipeline() -> RetrievalPipeline:
    """Construct the lazy three-source RetrievalPipeline using existing modules."""
    config = RetrievalPipelineConfig(
        enable_qdrant=True,
        enable_pubmed=True,
        enable_serper=True,
        max_iterations=get_max_retrieval_iterations(),
    )
    return RetrievalPipeline(
        config=config,
        privacy_validator=PRIVACY_VALIDATOR,
    )


def get_retrieval_pipeline() -> RetrievalPipeline:
    """Lazily initialize and reuse one RetrievalPipeline across requests."""
    global _DEFAULT_PIPELINE
    with _PIPELINE_LOCK:
        if _DEFAULT_PIPELINE is None:
            _DEFAULT_PIPELINE = build_retrieval_pipeline()
        return _DEFAULT_PIPELINE


def reset_retrieval_pipeline() -> None:
    """Clear the cached pipeline instance (useful for tests or clean shutdown)."""
    global _DEFAULT_PIPELINE
    with _PIPELINE_LOCK:
        _DEFAULT_PIPELINE = None


def _execute_clinical_support(
    *,
    message: str,
    patient_context: dict,
    research_query: str | None = None,
) -> dict:
    """Invoke run_clinical_support with the integrated pipeline when accepted."""
    signature = inspect.signature(run_clinical_support)
    params = signature.parameters
    accepts_var_kw = any(
        p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values()
    )

    kwargs: dict = {
        "message": message,
        "patient_context": patient_context,
    }
    if accepts_var_kw or "retrieval_pipeline" in params:
        kwargs["retrieval_pipeline"] = get_retrieval_pipeline()
    if accepts_var_kw or "privacy_validator" in params:
        kwargs["privacy_validator"] = PRIVACY_VALIDATOR
    if research_query is not None and (accepts_var_kw or "research_query" in params):
        kwargs["research_query"] = research_query

    result = run_clinical_support(**kwargs)
    # Defense-in-depth response sanitization for legacy/custom callables too.
    if isinstance(result, dict):
        sensitive_literals = _collect_patient_context_literals(patient_context)
        sanitized = dict(result)
        if isinstance(sanitized.get("agent_outputs"), dict):
            sanitized["agent_outputs"] = _sanitize_agent_outputs(
                {
                    k: v if isinstance(v, str) else str(v)
                    for k, v in sanitized["agent_outputs"].items()
                },
                sensitive_literals=sensitive_literals,
                raw_message=message,
            )
        if isinstance(sanitized.get("answer"), str):
            sanitized["answer"] = _sanitize_output_text(
                sanitized["answer"],
                sensitive_literals=sensitive_literals,
                raw_message=message,
            )
        return sanitized
    return result


class RequestHandler(BaseHTTPRequestHandler):
    def _send(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        # Server-to-server internal API: deliberately emit NO browser CORS headers.
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        # Browser CORS preflight is not supported on this internal service.
        self._send(405, {"error": "method_not_allowed"})

    def do_GET(self) -> None:
        # /health is intentionally unauthenticated for local liveness probes
        # and returns only non-sensitive service metadata.
        if self.path == "/health":
            self._send(
                200,
                {
                    "status": "ok",
                    "service": "medibridge-research-ai",
                    "workflow": "five_agent_retrieval",
                },
            )
        else:
            self._send(404, {"error": "not_found"})

    def do_POST(self) -> None:
        if self.path != "/api/assistant/analyze":
            self._send(404, {"error": "not_found"})
            return

        if not is_internal_token_authorized(self.headers):
            self._send(401, {"error": "unauthorized"})
            return

        # Validate request size.
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send(400, {"error": "invalid_content_length"})
            return

        if length <= 0:
            self._send(400, {"error": "empty_request_body"})
            return

        if length > 1_000_000:
            self._send(413, {"error": "invalid_request_size"})
            return

        # Parse JSON separately from AI execution.
        try:
            raw_body = self.rfile.read(length)
            if len(raw_body) != length:
                self._send(400, {"error": "incomplete_request_body"})
                return

            payload = json.loads(raw_body)
        except (ValueError, UnicodeDecodeError):
            self._send(400, {"error": "invalid_json"})
            return

        # Validate the JSON structure.
        if not isinstance(payload, dict):
            self._send(400, {"error": "request_body_must_be_object"})
            return

        message = payload.get("message")
        if not isinstance(message, str) or not message.strip():
            self._send(400, {"error": "message_required"})
            return

        if payload.get("consent") is not True:
            self._send(403, {"error": "explicit_consent_required"})
            return

        patient_context = payload.get("patient_context", {})
        if not isinstance(patient_context, dict):
            self._send(400, {"error": "patient_context_must_be_object"})
            return

        raw_research_query = payload.get("research_query")
        research_query: str | None = None
        if raw_research_query is not None:
            if not isinstance(raw_research_query, str):
                self._send(400, {"error": "research_query_must_be_string"})
                return
            cleaned_query = raw_research_query.strip()
            if cleaned_query:
                check = PRIVACY_VALIDATOR(cleaned_query)
                if not isinstance(check, PrivacyCheckResult) or not check.allowed:
                    self._send(
                        400,
                        {
                            "error": "privacy_validation_failed",
                            "message": (
                                "Research query rejected by privacy validation "
                                "before external retrieval."
                            ),
                        },
                    )
                    return
                research_query = cleaned_query

        # Execute the integrated AI workflow.
        try:
            result = _execute_clinical_support(
                message=message.strip(),
                patient_context=patient_context,
                research_query=research_query,
            )
            self._send(200, result)
        except ProviderReliabilityError as exc:
            # Map upstream rate limits / temporary overload to explicit sanitized HTTP status.
            logger.warning(
                "AI workflow provider error. code=%s status=%s",
                exc.code,
                exc.status_code,
            )
            self._send(
                exc.status_code,
                {
                    "error": exc.code,
                    "message": str(exc),
                },
            )
        except Exception as exc:
            # Log only the exception type. Never log patient data,
            # provider error messages, prompts, or API credentials.
            logger.error(
                "AI workflow failed. Exception type: %s",
                type(exc).__name__,
            )

            self._send(
                500,
                {
                    "error": "ai_workflow_failed",
                    "message": "Check server logs.",
                },
            )

    def log_message(self, format: str, *args) -> None:
        # Keep request content out of routine logs.
        super().log_message(format, *args)


if __name__ == "__main__":
    host = os.getenv("AI_SERVICE_HOST", "127.0.0.1")
    port = int(os.getenv("AI_SERVICE_PORT", "8090"))
    threading.Thread(target=warmup_embedding_model_if_enabled, daemon=True).start()
    ThreadingHTTPServer((host, port), RequestHandler).serve_forever()
