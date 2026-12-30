
from types import SimpleNamespace

from ai_service import orchestrator


def test_orchestrator_runs_five_sequential_tasks(monkeypatch):
    task_outputs = []

    class FakeTask:
        def __init__(self, description, expected_output, agent, context=None):
            self.description = description
            self.expected_output = expected_output
            self.agent = agent
            self.context = context or []
            self.output = None

            task_outputs.append(self)

    class FakeCrew:
        def __init__(self, agents, tasks, process, verbose):
            self.agents = agents
            self.tasks = tasks
            self.process = process
            self.verbose = verbose

        def kickoff(self, inputs):
            for index, task in enumerate(self.tasks, start=1):
                task.output = SimpleNamespace(
                    raw=f"Output from agent {index}"
                )

            return SimpleNamespace(raw="Final result")

    fake_agents = {
        "clarifier": "Clarifier",
        "rag_analyzer": "RAG Analyzer",
        "evidence_scanner": "Evidence Scanner",
        "data_fusion": "Data Fusion",
        "adaptive_optimizer": "Adaptive Optimizer",
    }

    monkeypatch.setattr(
        orchestrator,
        "build_agents",
        lambda models: fake_agents,
    )

    monkeypatch.setattr(
        orchestrator,
        "get_model_config",
        lambda: object(),
    )

    monkeypatch.setattr(orchestrator, "Task", FakeTask)
    monkeypatch.setattr(orchestrator, "Crew", FakeCrew)

    result = orchestrator.run_clinical_support(
        message="I have a mild headache.",
        patient_context={},
    )

    assert len(task_outputs) == 5

    assert [task.agent for task in task_outputs] == [
        "Clarifier",
        "RAG Analyzer",
        "Evidence Scanner",
        "Data Fusion",
        "Adaptive Optimizer",
    ]

    assert result["answer"] == "Output from agent 4"
    assert len(result["agent_outputs"]) == 5
    assert result["retrieval_status"] == "not_connected"
    assert result["external_evidence_status"] == "not_connected"
