import json
import threading
from http.server import ThreadingHTTPServer
from types import SimpleNamespace
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import pytest
import server

from ai_service import orchestrator
from ai_service.pubmed_client import AbstractSection, PubMedArticle, PubMedClientError, PubMedSearchResult
from ai_service.retrieval_pipeline import RetrievalPipeline, RetrievalPipelineConfig
from ai_service.serper_client import SerperClientError, SerperSearchItem, SerperSearchResult
from ai_service.vector_store import CollectionInfo, SearchResult, VectorStoreError


@pytest.fixture
def api_server(monkeypatch):
    def mock_clinical_support(message, patient_context):
        return {
            "answer": "Test clinical summary",
            "agent_outputs": {
                "clinical_text_clarifier": "Clarified",
                "symptom_rag_analyzer": "Analyzed",
                "evidence_based_scanner": "Reviewed",
                "clinical_data_fusion": "Fused",
                "adaptive_optimizer": "STOP",
            },
            "retrieval_status": "not_connected",
            "external_evidence_status": "not_connected",
        }

    monkeypatch.setattr(
        server,
        "run_clinical_support",
        mock_clinical_support,
    )

    httpd = ThreadingHTTPServer(
        ("127.0.0.1", 0),
        server.RequestHandler,
    )

    thread = threading.Thread(
        target=httpd.serve_forever,
        daemon=True,
    )
    thread.start()

    yield f"http://127.0.0.1:{httpd.server_port}"

    httpd.shutdown()
    httpd.server_close()
    thread.join()


@pytest.fixture
def integrated_server(monkeypatch):
    """HTTP server wired to the real orchestrator.run_clinical_support with mocked Crew + retrieval."""
    server.reset_retrieval_pipeline()

    class FakeTask:
        def __init__(self, description, expected_output, agent, context=None):
            self.description = description
            self.expected_output = expected_output
            self.agent = agent
            self.context = context or []
            self.output = None

    class FakeCrew:
        def __init__(self, agents, tasks, process, verbose):
            self.tasks = tasks

        def kickoff(self, inputs):
            for task in self.tasks:
                if task.agent == "Clarifier":
                    task.output = SimpleNamespace(
                        raw="Summary.\nRESEARCH_QUERY: type 2 diabetes metformin"
                    )
                elif task.agent == "Adaptive Optimizer":
                    task.output = SimpleNamespace(
                        raw='{"status": "STOP", "reason": "Sufficient.", "next_query": null}'
                    )
                else:
                    task.output = SimpleNamespace(raw=f"Output from {task.agent}")
            return SimpleNamespace(raw="Output from last task")

    fake_agents = {
        "clarifier": "Clarifier",
        "rag_analyzer": "RAG Analyzer",
        "evidence_scanner": "Evidence Scanner",
        "data_fusion": "Data Fusion",
        "adaptive_optimizer": "Adaptive Optimizer",
    }
    monkeypatch.setattr(orchestrator, "build_agents", lambda models: fake_agents)
    monkeypatch.setattr(orchestrator, "get_model_config", lambda: object())
    monkeypatch.setattr(orchestrator, "Task", FakeTask)
    monkeypatch.setattr(orchestrator, "Crew", FakeCrew)
    monkeypatch.setattr(server, "run_clinical_support", orchestrator.run_clinical_support)

    httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.RequestHandler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()

    yield f"http://127.0.0.1:{httpd.server_port}"

    httpd.shutdown()
    httpd.server_close()
    thread.join()
    server.reset_retrieval_pipeline()


def post_json(base_url, payload):
    request = Request(
        f"{base_url}/api/assistant/analyze",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        response = urlopen(request)
        return response.status, json.loads(response.read())
    except HTTPError as error:
        return error.code, json.loads(error.read())


def _make_fake_pipeline(
    *,
    qdrant_fail=None,
    pubmed_fail=None,
    serper_fail=None,
):
    class _Embedder:
        def embed_texts(self, texts):
            return [(1.0, 0.0, 0.0, 0.0) for _ in texts]

    class _Store:
        def get_collection_info(self):
            if qdrant_fail:
                raise qdrant_fail
            return CollectionInfo("col", 4, "cosine", 1, "green")

        def search(self, query_vector, **kwargs):
            return [
                SearchResult(
                    point_id="00000000-0000-0000-0000-000000000001",
                    chunk_id="mb-q1",
                    score=0.91,
                    document_name="guideline.pdf",
                    page_number=1,
                    text="Local clinical guideline snippet.",
                    source="who_guidelines",
                    embedding_model="pritamdeka/S-PubMedBert-MS-MARCO",
                    source_metadata={},
                    metadata={},
                )
            ]

    class _PubMed:
        def search(self, query, **kwargs):
            if pubmed_fail:
                raise pubmed_fail
            return PubMedSearchResult(("38763510",), 1, 0, 5, {})

        def fetch_articles(self, pmids):
            return [
                PubMedArticle(
                    pmid="38763510",
                    title="Metformin trial",
                    abstract="Trial summary.",
                    abstract_sections=(AbstractSection("ABSTRACT", "Trial summary."),),
                    authors=("Asha Patel",),
                    journal="Diabetes Journal",
                    publication_date="2024-07",
                    doi="10.1000/trial",
                    metadata={"source": "pubmed", "pmid": "38763510"},
                )
            ]

    class _Serper:
        def search(self, query, **kwargs):
            if serper_fail:
                raise serper_fail
            return SerperSearchResult(
                query=query,
                effective_query=query,
                results=(
                    SerperSearchItem(
                        title="WHO Diabetes",
                        url="https://www.who.int/diabetes",
                        snippet="Web overview.",
                        domain="who.int",
                        position=1,
                        query=query,
                        metadata={"source": "serper", "source_type": "web_search"},
                    ),
                ),
                metadata={},
            )

    return RetrievalPipeline(
        config=RetrievalPipelineConfig(max_iterations=2),
        embedder=_Embedder(),
        vector_store=_Store(),
        pubmed_client=_PubMed(),
        serper_client=_Serper(),
        privacy_validator=server.PRIVACY_VALIDATOR,
    )


def test_health_endpoint(api_server):
    response = urlopen(f"{api_server}/health")

    assert response.status == 200
    body = json.loads(response.read())
    assert body["status"] == "ok"
    assert body["service"] == "medibridge-research-ai"


def test_unknown_endpoint(api_server):
    with pytest.raises(HTTPError) as error:
        urlopen(f"{api_server}/unknown")

    assert error.value.code == 404


def test_valid_analysis_request(api_server):
    status, result = post_json(
        api_server,
        {
            "message": "I have a mild headache.",
            "patient_context": {},
            "consent": True,
        },
    )

    assert status == 200
    assert result["answer"] == "Test clinical summary"
    assert len(result["agent_outputs"]) == 5


def test_missing_message(api_server):
    status, result = post_json(
        api_server,
        {"consent": True},
    )

    assert status == 400
    assert result["error"] == "message_required"


def test_missing_consent(api_server):
    status, result = post_json(
        api_server,
        {
            "message": "I have a headache.",
            "consent": False,
        },
    )

    assert status == 403
    assert result["error"] == "explicit_consent_required"


def test_consent_field_omitted(api_server):
    status, result = post_json(
        api_server,
        {"message": "I have a headache."},
    )

    assert status == 403
    assert result["error"] == "explicit_consent_required"


def test_malformed_json(api_server):
    request = Request(
        f"{api_server}/api/assistant/analyze",
        data=b"{invalid json",
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    with pytest.raises(HTTPError) as error:
        urlopen(request)

    assert error.value.code == 400


def test_ai_workflow_failure(api_server, monkeypatch):
    def failing_workflow(message, patient_context):
        raise RuntimeError("Sensitive provider error")

    monkeypatch.setattr(
        server,
        "run_clinical_support",
        failing_workflow,
    )

    status, result = post_json(
        api_server,
        {
            "message": "I have a headache.",
            "patient_context": {},
            "consent": True,
        },
    )

    assert status == 500
    assert result["error"] == "ai_workflow_failed"
    assert "Sensitive provider error" not in str(result)


def test_non_object_json(api_server):
    request = Request(
        f"{api_server}/api/assistant/analyze",
        data=json.dumps(["invalid", "body"]).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    with pytest.raises(HTTPError) as error:
        urlopen(request)

    assert error.value.code == 400


def test_invalid_patient_context(api_server):
    status, result = post_json(
        api_server,
        {
            "message": "I have a headache.",
            "patient_context": ["invalid"],
            "consent": True,
        },
    )

    assert status == 400
    assert result["error"] == "patient_context_must_be_object"


def test_integrated_http_request_returns_evidence_citations_and_statuses(integrated_server, monkeypatch):
    monkeypatch.setattr(server, "get_retrieval_pipeline", lambda: _make_fake_pipeline())

    status, result = post_json(
        integrated_server,
        {
            "message": "Metformin for type 2 diabetes.",
            "patient_context": {"name": "PRIVATE_PATIENT_NAME"},
            "consent": True,
        },
    )

    assert status == 200
    assert result["answer"] == "Output from Data Fusion"
    assert len(result["agent_outputs"]) == 5
    assert result["retrieval_status"] == "ok"
    assert result["external_evidence_status"] == "ok"
    assert result["iterations_completed"] == 1
    assert result["stopping_reason"] == "evaluator_stop"
    assert len(result["evidence"]) == 3
    assert len(result["citations"]) == 3
    assert len(result["evidence_by_source"]["qdrant"]) == 1
    assert len(result["evidence_by_source"]["pubmed"]) == 1
    assert len(result["evidence_by_source"]["web_search"]) == 1
    assert "disclaimer" in result
    assert "privacy_notice" in result["retrieval_metadata"]
    assert "PRIVATE_PATIENT_NAME" not in json.dumps(result)


def test_privacy_validation_rejects_phi_in_explicit_research_query(integrated_server, monkeypatch):
    monkeypatch.setattr(server, "get_retrieval_pipeline", lambda: _make_fake_pipeline())

    for phi_query in (
        "diabetes patient@example.com",
        "metformin 123-45-6789",
        "MRN: 123456 diabetes",
    ):
        status, result = post_json(
            integrated_server,
            {
                "message": "Diabetes question.",
                "research_query": phi_query,
                "consent": True,
            },
        )
        assert status == 400
        assert result["error"] == "privacy_validation_failed"
        assert phi_query not in json.dumps(result)

    status_bad_type, err_bad_type = post_json(
        integrated_server,
        {
            "message": "Diabetes question.",
            "research_query": 12345,
            "consent": True,
        },
    )
    assert status_bad_type == 400
    assert err_bad_type["error"] == "research_query_must_be_string"


def test_partial_and_total_source_failures_degrade_safely(integrated_server, monkeypatch):
    # Missing Serper API key + Qdrant ok + PubMed ok.
    monkeypatch.setattr(
        server,
        "get_retrieval_pipeline",
        lambda: _make_fake_pipeline(
            serper_fail=SerperClientError("missing_api_key", "SERPER_API_KEY is not configured.")
        ),
    )
    status, res_no_key = post_json(
        integrated_server,
        {"message": "Diabetes.", "consent": True},
    )
    assert status == 200
    assert res_no_key["retrieval_status"] == "ok"
    assert res_no_key["external_evidence_status"] == "partial"
    statuses = {s["source"]: s for s in res_no_key["source_statuses"]}
    assert statuses["web_search"]["error_code"] == "missing_api_key"

    # Qdrant unavailable + PubMed ok + Serper ok.
    monkeypatch.setattr(
        server,
        "get_retrieval_pipeline",
        lambda: _make_fake_pipeline(
            qdrant_fail=VectorStoreError("connection_failed", "Qdrant unavailable.")
        ),
    )
    status, res_no_q = post_json(
        integrated_server,
        {"message": "Diabetes.", "consent": True},
    )
    assert status == 200
    assert res_no_q["retrieval_status"] == "failed"
    assert res_no_q["external_evidence_status"] == "ok"

    # All sources unavailable -> HTTP 200 with sanitized status and no leaked secrets.
    monkeypatch.setattr(
        server,
        "get_retrieval_pipeline",
        lambda: _make_fake_pipeline(
            qdrant_fail=VectorStoreError("connection_failed", "Qdrant unavailable."),
            pubmed_fail=PubMedClientError("network_error", "Failed to communicate with NCBI E-utilities."),
            serper_fail=RuntimeError("SECRET_SERPER_TOKEN_XYZ"),
        ),
    )
    status, res_all_fail = post_json(
        integrated_server,
        {"message": "Diabetes.", "consent": True},
    )
    assert status == 200
    assert res_all_fail["retrieval_status"] == "failed"
    assert res_all_fail["external_evidence_status"] == "failed"
    assert res_all_fail["stopping_reason"] == "all_sources_failed"
    assert "SECRET_SERPER_TOKEN_XYZ" not in json.dumps(res_all_fail)


def test_sanitizing_log_filter_redacts_secrets_and_provider_errors(monkeypatch):
    import logging

    monkeypatch.setenv("GEMINI_API_KEY", "TEST_GEMINI_SECRET_987654")
    monkeypatch.setenv("SERPER_API_KEY", "TEST_SERPER_SECRET_123456")

    log_filter = server.SanitizingLogFilter()

    # Provider error from CrewAI / root preserves status code and redacts body/PHI.
    provider_rec = logging.LogRecord(
        name="crewai.flow.runtime",
        level=logging.ERROR,
        pathname="x.py",
        lineno=1,
        msg=(
            "Error executing listener call_llm_and_parse: 404 NOT_FOUND. "
            "{'error': {'code': 404, 'message': 'PATIENT_NAME_XYZ TEST_GEMINI_SECRET_987654'}}"
        ),
        args=(),
        exc_info=None,
    )
    assert log_filter.filter(provider_rec) is True
    rendered = provider_rec.getMessage()
    assert "status=404" in rendered
    assert "PATIENT_NAME_XYZ" not in rendered
    assert "TEST_GEMINI_SECRET_987654" not in rendered

    # URL keys, Bearer tokens, Google API keys, and env secrets are redacted.
    url_rec = logging.LogRecord(
        name="httpx2",
        level=logging.INFO,
        pathname="x.py",
        lineno=1,
        msg=(
            "POST https://example.com/v1?key=abc123SECRET&api_key=TEST_SERPER_SECRET_123456 "
            "Authorization: Bearer tok_999999 AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz12"
        ),
        args=(),
        exc_info=None,
    )
    assert log_filter.filter(url_rec) is True
    url_msg = url_rec.getMessage()
    assert "abc123SECRET" not in url_msg
    assert "TEST_SERPER_SECRET_123456" not in url_msg
    assert "tok_999999" not in url_msg
    assert "AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz12" not in url_msg
    assert "[REDACTED]" in url_msg

    # Normal application INFO logs are NOT suppressed or altered.
    info_rec = logging.LogRecord(
        name="medibridge.ai_service",
        level=logging.INFO,
        pathname="server.py",
        lineno=1,
        msg="AI service started on port 8090.",
        args=(),
        exc_info=None,
    )
    assert log_filter.filter(info_rec) is True
    assert info_rec.getMessage() == "AI service started on port 8090."


def test_http_response_redacts_synthetic_markers_from_context_message_and_clarifier(
    api_server,
    monkeypatch,
):
    ctx_marker = "HTTP_SYNTH_CTX_MARKER_Z4K9"
    msg_text = "HTTP_SYNTH_RAW_MSG: research question on metformin and HbA1c."

    def echoing_workflow(message, patient_context):
        return {
            "answer": f"Metformin summary referencing {ctx_marker}.",
            "agent_outputs": {
                "clinical_text_clarifier": (
                    f"Clarified concern about metformin and HbA1c. "
                    f"Context echo: {ctx_marker}. Raw echo: {msg_text}"
                ),
                "symptom_rag_analyzer": "Grounded metformin analysis.",
                "evidence_based_scanner": "Evidence reviewed.",
                "clinical_data_fusion": f"Metformin summary referencing {ctx_marker}.",
                "adaptive_optimizer": '{"status": "STOP", "reason": "ok"}',
            },
            "retrieval_status": "empty",
            "external_evidence_status": "partial",
        }

    monkeypatch.setattr(server, "run_clinical_support", echoing_workflow)

    status, result = post_json(
        api_server,
        {
            "message": msg_text,
            "patient_context": {"note": ctx_marker},
            "consent": True,
        },
    )

    assert status == 200
    serialized = json.dumps(result)
    assert ctx_marker not in serialized
    assert msg_text not in serialized
    assert "[REDACTED]" in result["answer"]
    assert "[RAW_MESSAGE_REDACTED]" in result["agent_outputs"]["clinical_text_clarifier"]
    assert "metformin and HbA1c" in result["agent_outputs"]["clinical_text_clarifier"]


def test_internal_token_enforcement_when_configured(api_server, monkeypatch):
    secret_token = "INTERNAL_TEST_TOKEN_SECRET_42"
    monkeypatch.setenv("AI_INTERNAL_TOKEN", secret_token)

    # /health stays intentionally reachable for local liveness checks.
    health_resp = urlopen(f"{api_server}/health")
    assert health_resp.status == 200

    payload = json.dumps({"message": "Metformin study", "consent": True}).encode("utf-8")

    # Missing token -> 401
    req_missing = Request(
        f"{api_server}/api/assistant/analyze",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with pytest.raises(HTTPError) as err_missing:
        urlopen(req_missing)
    assert err_missing.value.code == 401
    missing_body = err_missing.value.read().decode("utf-8")
    assert secret_token not in missing_body

    # Wrong token -> 401
    req_wrong = Request(
        f"{api_server}/api/assistant/analyze",
        data=payload,
        headers={"Content-Type": "application/json", "X-Internal-Token": "wrong-token"},
        method="POST",
    )
    with pytest.raises(HTTPError) as err_wrong:
        urlopen(req_wrong)
    assert err_wrong.value.code == 401
    wrong_body = err_wrong.value.read().decode("utf-8")
    assert secret_token not in wrong_body
    assert "wrong-token" not in wrong_body

    # Valid token -> 200
    req_ok = Request(
        f"{api_server}/api/assistant/analyze",
        data=payload,
        headers={"Content-Type": "application/json", "X-Internal-Token": secret_token},
        method="POST",
    )
    ok_resp = urlopen(req_ok)
    assert ok_resp.status == 200


def test_cors_headers_removed_and_options_rejected(api_server):
    health_resp = urlopen(f"{api_server}/health")
    assert health_resp.status == 200
    assert health_resp.headers.get("Access-Control-Allow-Origin") is None
    assert health_resp.headers.get("Access-Control-Allow-Headers") is None
    assert health_resp.headers.get("Access-Control-Allow-Methods") is None

    req_options = Request(f"{api_server}/api/assistant/analyze", method="OPTIONS")
    with pytest.raises(HTTPError) as err_opt:
        urlopen(req_options)
    assert err_opt.value.code == 405
    assert err_opt.value.headers.get("Access-Control-Allow-Origin") is None


def test_max_retrieval_iterations_env_configuration(monkeypatch):
    monkeypatch.delenv("MAX_RETRIEVAL_ITERATIONS", raising=False)
    assert server.get_max_retrieval_iterations() == 1
    assert RetrievalPipelineConfig().max_iterations == 1

    monkeypatch.setenv("MAX_RETRIEVAL_ITERATIONS", "2")
    assert server.get_max_retrieval_iterations() == 2

    monkeypatch.setenv("MAX_RETRIEVAL_ITERATIONS", "invalid")
    assert server.get_max_retrieval_iterations() == 1

    monkeypatch.setenv("MAX_RETRIEVAL_ITERATIONS", "99")
    assert server.get_max_retrieval_iterations() == 1


def test_provider_rate_limit_maps_to_sanitized_429(api_server, monkeypatch):
    def rate_limited_workflow(message, patient_context):
        raise server.ProviderReliabilityError(
            "provider_rate_limited",
            429,
            "Research AI provider rate limit reached.",
        )

    monkeypatch.setattr(server, "run_clinical_support", rate_limited_workflow)
    status, result = post_json(
        api_server,
        {"message": "Metformin study", "consent": True},
    )
    assert status == 429
    assert result["error"] == "provider_rate_limited"
    assert "GEMINI_API_KEY" not in json.dumps(result)


def test_bounded_retry_respects_retry_after_and_stops_at_limit():
    import time
    from types import SimpleNamespace

    class _Fake429Error(Exception):
        def __init__(self, retry_after=None):
            super().__init__("429 RESOURCE_EXHAUSTED SECRET_KEY_123")
            self.code = 429
            self.response = SimpleNamespace(
                status_code=429,
                headers={"Retry-After": retry_after} if retry_after is not None else {},
            )

    sleeps: list[float] = []
    calls = {"n": 0}

    def always_429():
        calls["n"] += 1
        raise _Fake429Error(retry_after="3")

    with pytest.raises(orchestrator.ProviderReliabilityError) as err:
        orchestrator._execute_with_bounded_retry(
            always_429,
            deadline=time.monotonic() + 60.0,
            max_retries=2,
            sleep_fn=lambda s: sleeps.append(s),
        )
    assert err.value.status_code == 429
    assert err.value.code == "provider_rate_limited"
    assert "SECRET_KEY_123" not in str(err.value)
    assert calls["n"] == 3  # 1 initial + 2 retries
    assert sleeps == [3.0, 3.0]

    # Retry-After > MAX_RETRY_AFTER_WAIT_SECONDS is clamped, and succeeds on retry.
    sleeps2: list[float] = []
    state = {"n": 0}

    def fail_once():
        state["n"] += 1
        if state["n"] == 1:
            raise _Fake429Error(retry_after="999")
        return "ok"

    outcome, retry_count = orchestrator._execute_with_bounded_retry(
        fail_once,
        deadline=time.monotonic() + 60.0,
        max_retries=1,
        sleep_fn=lambda s: sleeps2.append(s),
    )
    assert outcome == "ok"
    assert retry_count == 1
    assert sleeps2 == [orchestrator.MAX_RETRY_AFTER_WAIT_SECONDS]
