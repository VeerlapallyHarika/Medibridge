
from ai_service import agents
from ai_service.config import ModelConfig


def test_builds_all_five_agents(monkeypatch):
    created_agents = []
    created_models = []

    def fake_llm(model, **kwargs):
        created_models.append(model)
        return model

    def fake_agent(**kwargs):
        created_agents.append(kwargs)
        return kwargs

    monkeypatch.setattr(agents, "LLM", fake_llm)
    monkeypatch.setattr(agents, "Agent", fake_agent)

    for env_name in [
        "CLARIFIER_API_KEY",
        "RAG_ANALYZER_API_KEY",
        "EVIDENCE_SCANNER_API_KEY",
        "DATA_FUSION_API_KEY",
        "ADAPTIVE_OPTIMIZER_API_KEY",
    ]:
        monkeypatch.delenv(env_name, raising=False)

    models = ModelConfig(
        clarifier="gemini/test-clarifier",
        rag_analyzer="gemini/test-rag",
        evidence_scanner="gemini/test-evidence",
        data_fusion="gemini/test-fusion",
        adaptive_optimizer="gemini/test-optimizer",
    )

    result = agents.build_agents(models)

    assert len(result) == 5
    assert len(created_agents) == 5
    assert len(created_models) == 5

    assert set(result.keys()) == {
        "clarifier",
        "rag_analyzer",
        "evidence_scanner",
        "data_fusion",
        "adaptive_optimizer",
    }

    assert created_models == [
        "gemini/test-clarifier",
        "gemini/test-rag",
        "gemini/test-evidence",
        "gemini/test-fusion",
        "gemini/test-optimizer",
    ]

    for agent_config in created_agents:
        assert agent_config["allow_delegation"] is False
        assert agent_config["verbose"] is False
        assert agent_config["llm"] is not None

    roles_by_key = {key: cfg["role"] for key, cfg in result.items()}
    assert roles_by_key == {
        "clarifier": "Clinical Text Clarifier Agent",
        "rag_analyzer": "Symptom RAG Analyzer Agent",
        "evidence_scanner": "Evidence-Based Scanner Agent",
        "data_fusion": "Clinical Data Fusion Agent",
        "adaptive_optimizer": "Adaptive Optimizer Agent",
    }
    assert "not automatically assume" in result["evidence_scanner"]["goal"].lower()
    assert "need_more_evidence" in result["adaptive_optimizer"]["goal"].lower()
    assert "de-identified" in result["clarifier"]["goal"].lower()
