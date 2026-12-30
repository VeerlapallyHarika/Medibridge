
import pytest

from ai_service.config import get_model_config


def test_model_config_loads_all_five_agents(monkeypatch):
    expected = {
        "CLARIFIER_MODEL": "gemini/test-model",
        "RAG_ANALYZER_MODEL": "gemini/test-model",
        "EVIDENCE_SCANNER_MODEL": "gemini/test-model",
        "DATA_FUSION_MODEL": "gemini/test-model",
        "ADAPTIVE_OPTIMIZER_MODEL": "gemini/test-model",
    }

    for name, value in expected.items():
        monkeypatch.setenv(name, value)

    config = get_model_config()

    assert config.clarifier == "gemini/test-model"
    assert config.rag_analyzer == "gemini/test-model"
    assert config.evidence_scanner == "gemini/test-model"
    assert config.data_fusion == "gemini/test-model"
    assert config.adaptive_optimizer == "gemini/test-model"


def test_model_config_rejects_missing_variable(monkeypatch):
    variables = [
        "CLARIFIER_MODEL",
        "RAG_ANALYZER_MODEL",
        "EVIDENCE_SCANNER_MODEL",
        "DATA_FUSION_MODEL",
        "ADAPTIVE_OPTIMIZER_MODEL",
    ]

    for name in variables:
        monkeypatch.delenv(name, raising=False)

    with pytest.raises(RuntimeError, match="CLARIFIER_MODEL"):
        get_model_config()
