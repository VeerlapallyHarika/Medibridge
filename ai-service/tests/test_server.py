
import json
import threading
from http.server import ThreadingHTTPServer
from urllib.request import Request, urlopen
from urllib.error import HTTPError

import pytest
import server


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


def test_health_endpoint(api_server):
    response = urlopen(f"{api_server}/health")

    assert response.status == 200
    assert json.loads(response.read())["status"] == "ok"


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
