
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


def test_env_example_uses_current_supported_gemini_models():
    from pathlib import Path

    env_example = Path(__file__).resolve().parent.parent / ".env.example"
    content = env_example.read_text(encoding="utf-8")
    values = {}
    for line in content.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip()

    model_keys = [
        "CLARIFIER_MODEL",
        "RAG_ANALYZER_MODEL",
        "EVIDENCE_SCANNER_MODEL",
        "DATA_FUSION_MODEL",
        "ADAPTIVE_OPTIMIZER_MODEL",
    ]
    for key in model_keys:
        assert key in values
        assert values[key].startswith("gemini/")
        assert "gemini-2.5-" not in values[key]

    assert values["CLARIFIER_MODEL"] == "gemini/gemini-3.5-flash-lite"
    assert values["ADAPTIVE_OPTIMIZER_MODEL"] == "gemini/gemini-3.5-flash-lite"
    assert values["RAG_ANALYZER_MODEL"] == "gemini/gemini-3.5-flash"
    assert values["EVIDENCE_SCANNER_MODEL"] == "gemini/gemini-3.5-flash"
    assert values["DATA_FUSION_MODEL"] == "gemini/gemini-3.5-flash"
