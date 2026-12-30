import json
from types import SimpleNamespace

from ai_service import orchestrator
from ai_service.pubmed_client import AbstractSection, PubMedArticle, PubMedSearchResult
from ai_service.retrieval_pipeline import (
    PrivacyCheckResult,
    RetrievalPipeline,
    RetrievalPipelineConfig,
)
from ai_service.serper_client import SerperSearchItem, SerperSearchResult
from ai_service.vector_store import CollectionInfo, SearchResult, VectorStoreError


def _patch_fake_crew(monkeypatch, agent_outputs_by_call):
    """Patch Crew/Task/build_agents/get_model_config with deterministic scripted outputs."""
    recorded_runs = []

    class FakeTask:
        def __init__(self, description, expected_output, agent, context=None):
            self.description = description
            self.expected_output = expected_output
            self.agent = agent
            self.context = context or []
            self.output = None

    class FakeCrew:
        def __init__(self, agents, tasks, process, verbose):
            self.agents = agents
            self.tasks = tasks
            self.process = process
            self.verbose = verbose

        def kickoff(self, inputs):
            scripted = agent_outputs_by_call.pop(0)
            recorded_runs.append(
                {
                    "agents": [t.agent for t in self.tasks],
                    "inputs": dict(inputs),
                    "descriptions": [t.description for t in self.tasks],
                }
            )
            for task in self.tasks:
                task.output = SimpleNamespace(raw=scripted[task.agent])
            return SimpleNamespace(raw=scripted[self.tasks[-1].agent])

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
    return recorded_runs


class _FakeEmbedder:
    def embed_texts(self, texts):
        return [(1.0, 0.0, 0.0, 0.0) for _ in texts]


class _FakeVectorStore:
    def __init__(self, results=None, fail=None):
        self.results = results if results is not None else []
        self.fail = fail

    def get_collection_info(self):
        if self.fail:
            raise self.fail
        return CollectionInfo("col", 4, "cosine", len(self.results), "green")

    def search(self, query_vector, **kwargs):
        return list(self.results)


class _FakePubMedClient:
    def __init__(self, articles_by_query, fail=None):
        self.articles_by_query = articles_by_query
        self.fail = fail
        self.queries = []

    def search(self, query, **kwargs):
        self.queries.append(query)
        if self.fail:
            raise self.fail
        items = self.articles_by_query.get(query, [])
        return PubMedSearchResult(
            pmids=tuple(a.pmid for a in items),
            total_count=len(items),
            retstart=0,
            retmax=5,
            metadata={},
        )

    def fetch_articles(self, pmids):
        out = []
        for items in self.articles_by_query.values():
            for art in items:
                if art.pmid in pmids and art not in out:
                    out.append(art)
        return out


class _FakeSerperClient:
    def __init__(self, items_by_query, fail=None):
        self.items_by_query = items_by_query
        self.fail = fail
        self.queries = []

    def search(self, query, **kwargs):
        self.queries.append(query)
        if self.fail:
            raise self.fail
        return SerperSearchResult(
            query=query,
            effective_query=query,
            results=tuple(self.items_by_query.get(query, [])),
            metadata={},
        )


def _pubmed_article(pmid: str, title: str = "Metformin RCT"):
    return PubMedArticle(
        pmid=pmid,
        title=title,
        abstract="Randomized controlled trial summary.",
        abstract_sections=(AbstractSection("ABSTRACT", "Randomized controlled trial summary."),),
        authors=("Asha Patel",),
        journal="Diabetes Journal",
        publication_date="2024-07",
        doi=f"10.1000/{pmid}",
        metadata={"source": "pubmed", "pmid": pmid, "has_abstract": True},
    )


def _serper_item(title: str, url: str):
    return SerperSearchItem(
        title=title,
        url=url,
        snippet="External web overview.",
        domain="who.int",
        position=1,
        query="q",
        metadata={"source": "serper", "source_type": "web_search"},
    )


def _qdrant_hit(chunk_id: str = "mb-local-1"):
    return SearchResult(
        point_id="00000000-0000-0000-0000-000000000001",
        chunk_id=chunk_id,
        score=0.92,
        document_name="clinic_guide.pdf",
        page_number=2,
        text="Local guideline excerpt on glycemic targets.",
        source="who_guidelines",
        embedding_model="pritamdeka/S-PubMedBert-MS-MARCO",
        source_metadata={"corpus": "guidelines"},
        metadata={},
    )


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


def test_integrated_workflow_three_sources_and_stop_decision(monkeypatch):
    recorded = _patch_fake_crew(
        monkeypatch,
        [
            {
                "Clarifier": (
                    "Summary: Concern about glycemic therapy.\n"
                    "RESEARCH_QUERY: type 2 diabetes metformin"
                ),
            },
            {
                "RAG Analyzer": "Grounded analysis referencing retrieved items.",
                "Evidence Scanner": "Reviewed PubMed, Qdrant, and web provenance.",
                "Data Fusion": "Patient-friendly decision-support summary.",
                "Adaptive Optimizer": json.dumps(
                    {
                        "status": "STOP",
                        "reason": "Evidence coverage reviewed.",
                        "missing_evidence": "",
                        "next_query": None,
                    }
                ),
            },
        ],
    )

    pubmed = _FakePubMedClient({"type 2 diabetes metformin": [_pubmed_article("38763510")]})
    serper = _FakeSerperClient(
        {"type 2 diabetes metformin": [_serper_item("WHO Diabetes", "https://www.who.int/diabetes")]}
    )
    pipeline = RetrievalPipeline(
        config=RetrievalPipelineConfig(max_iterations=3),
        embedder=_FakeEmbedder(),
        vector_store=_FakeVectorStore(results=[_qdrant_hit()]),
        pubmed_client=pubmed,
        serper_client=serper,
    )

    result = orchestrator.run_clinical_support(
        message="Tell me about metformin for type 2 diabetes.",
        patient_context={"name": "SHOULD_NEVER_LEAVE_LOCAL"},
        retrieval_pipeline=pipeline,
        privacy_validator=lambda q: PrivacyCheckResult(
            allowed="SHOULD_NEVER_LEAVE_LOCAL" not in q
        ),
    )

    # Agent execution order: Clarifier -> (RAG Analyzer, Evidence Scanner, Data Fusion, Adaptive Optimizer)
    assert recorded[0]["agents"] == ["Clarifier"]
    assert recorded[1]["agents"] == [
        "RAG Analyzer",
        "Evidence Scanner",
        "Data Fusion",
        "Adaptive Optimizer",
    ]
    # Raw patient_context was never sent to PubMed or Serper.
    assert pubmed.queries == ["type 2 diabetes metformin"]
    assert serper.queries == ["type 2 diabetes metformin"]

    # Evidence provenance preserved in downstream inputs & returned result.
    rag_context = recorded[1]["inputs"]["retrieved_context"]
    ev_context = recorded[1]["inputs"]["evidence_context"]
    assert "PMID=38763510" in rag_context
    assert "doc=clinic_guide.pdf p.2" in rag_context
    assert "not automatically assumed peer-reviewed" in ev_context
    assert "not_clinically_validated" in ev_context

    assert result["answer"] == "Patient-friendly decision-support summary."
    assert result["retrieval_status"] == "ok"
    assert result["external_evidence_status"] == "ok"
    assert result["iterations_completed"] == 1
    assert result["stopping_reason"] == "evaluator_stop"
    assert len(result["citations"]) == 3
    assert len(result["evidence_by_source"]["qdrant"]) == 1
    assert len(result["evidence_by_source"]["pubmed"]) == 1
    assert len(result["evidence_by_source"]["web_search"]) == 1
    assert result["retrieval_metadata"]["optimizer_output_parsed"] is True


def test_adaptive_need_more_evidence_loop_and_max_iteration_cap(monkeypatch):
    recorded = _patch_fake_crew(
        monkeypatch,
        [
            {"Clarifier": "RESEARCH_QUERY: initial diabetes query"},
            {
                "RAG Analyzer": "Pass 1 analysis",
                "Evidence Scanner": "Pass 1 review",
                "Data Fusion": "Pass 1 fusion",
                "Adaptive Optimizer": json.dumps(
                    {
                        "status": "NEED_MORE_EVIDENCE",
                        "reason": "Need outcome data.",
                        "missing_evidence": "Long-term trial outcomes.",
                        "next_query": "refined diabetes outcomes",
                    }
                ),
            },
            {
                "RAG Analyzer": "Pass 2 analysis",
                "Evidence Scanner": "Pass 2 review",
                "Data Fusion": "Pass 2 fusion",
                "Adaptive Optimizer": json.dumps(
                    {
                        "status": "NEED_MORE_EVIDENCE",
                        "reason": "Still requesting more.",
                        "missing_evidence": "Subgroup data.",
                        "next_query": "third query beyond cap",
                    }
                ),
            },
        ],
    )

    pubmed = _FakePubMedClient(
        {
            "initial diabetes query": [_pubmed_article("11111111")],
            "refined diabetes outcomes": [_pubmed_article("22222222")],
        }
    )
    pipeline = RetrievalPipeline(
        config=RetrievalPipelineConfig(enable_qdrant=False, enable_serper=False, max_iterations=2),
        pubmed_client=pubmed,
    )

    result = orchestrator.run_clinical_support(
        message="Question about diabetes.",
        patient_context={},
        retrieval_pipeline=pipeline,
        privacy_validator=lambda q: True,
    )

    assert len(recorded) == 3  # 1 clarify + 2 downstream passes
    assert result["iterations_completed"] == 2
    assert result["stopping_reason"] == "max_iterations_reached"
    assert result["answer"] == "Pass 2 fusion"
    assert pubmed.queries == ["initial diabetes query", "refined diabetes outcomes"]


def test_malformed_optimizer_output_stops_safely(monkeypatch):
    _patch_fake_crew(
        monkeypatch,
        [
            {"Clarifier": "RESEARCH_QUERY: migraine overview"},
            {
                "RAG Analyzer": "Analysis",
                "Evidence Scanner": "Review",
                "Data Fusion": "Safe summary",
                "Adaptive Optimizer": "NOT VALID JSON OR LABELED STATUS",
            },
        ],
    )

    pipeline = RetrievalPipeline(
        config=RetrievalPipelineConfig(enable_qdrant=False, enable_serper=False, max_iterations=3),
        pubmed_client=_FakePubMedClient({"migraine overview": [_pubmed_article("33333333")]}),
    )

    result = orchestrator.run_clinical_support(
        message="Mild migraine question.",
        patient_context={},
        retrieval_pipeline=pipeline,
        privacy_validator=lambda q: True,
    )

    assert result["iterations_completed"] == 1
    assert result["stopping_reason"] == "evaluator_stop"
    assert result["retrieval_metadata"]["optimizer_output_parsed"] is False
    assert result["answer"] == "Safe summary"


def test_privacy_rejection_and_missing_validator_block_external_calls(monkeypatch):
    _patch_fake_crew(
        monkeypatch,
        [
            {"Clarifier": "RESEARCH_QUERY: PATIENT_SSN_999 diabetes"},
            {
                "RAG Analyzer": "No external evidence",
                "Evidence Scanner": "Flagged privacy block",
                "Data Fusion": "Cautious response without external search",
                "Adaptive Optimizer": '{"status": "STOP", "reason": "Blocked"}',
            },
        ],
    )

    pubmed = _FakePubMedClient({"diabetes": [_pubmed_article("44444444")]})
    pipeline = RetrievalPipeline(
        config=RetrievalPipelineConfig(enable_qdrant=False, enable_serper=False),
        pubmed_client=pubmed,
    )

    rejected = orchestrator.run_clinical_support(
        message="Patient question",
        patient_context={"mrn": "12345"},
        retrieval_pipeline=pipeline,
        privacy_validator=lambda q: "PATIENT_SSN" not in q,
    )
    assert rejected["external_evidence_status"] == "blocked_privacy"
    assert rejected["stopping_reason"] == "privacy_check_rejected"
    assert pubmed.queries == []
    assert "PATIENT_SSN_999" not in str(rejected["retrieval_metadata"])

    # Missing explicit privacy_validator blocks external calls cleanly.
    _patch_fake_crew(
        monkeypatch,
        [
            {"Clarifier": "RESEARCH_QUERY: asthma guidelines"},
            {
                "RAG Analyzer": "Analysis without external evidence",
                "Evidence Scanner": "External blocked",
                "Data Fusion": "Safe summary",
                "Adaptive Optimizer": '{"status": "STOP", "reason": "No validator"}',
            },
        ],
    )
    blocked = orchestrator.run_clinical_support(
        message="Asthma question",
        patient_context={},
        retrieval_pipeline=pipeline,
        privacy_validator=None,
    )
    assert blocked["external_evidence_status"] == "blocked_privacy_validator_required"
    assert pubmed.queries == []


def test_retrieval_failure_degrades_gracefully_without_exposing_secrets(monkeypatch):
    _patch_fake_crew(
        monkeypatch,
        [
            {"Clarifier": "RESEARCH_QUERY: hypertension therapy"},
            {
                "RAG Analyzer": "No retrieved evidence available.",
                "Evidence Scanner": "All sources failed.",
                "Data Fusion": "Transparent limitation summary.",
                "Adaptive Optimizer": '{"status": "STOP", "reason": "Retrieval failed"}',
            },
        ],
    )

    pipeline = RetrievalPipeline(
        config=RetrievalPipelineConfig(enable_qdrant=True, enable_pubmed=True, enable_serper=True),
        embedder=_FakeEmbedder(),
        vector_store=_FakeVectorStore(fail=VectorStoreError("connection_failed", "Qdrant unavailable.")),
        pubmed_client=_FakePubMedClient({}, fail=RuntimeError("SECRET_NCBI_KEY")),
        serper_client=_FakeSerperClient({}, fail=RuntimeError("SECRET_SERPER_KEY")),
    )

    result = orchestrator.run_clinical_support(
        message="Hypertension question",
        patient_context={},
        retrieval_pipeline=pipeline,
        privacy_validator=lambda q: True,
    )

    assert result["retrieval_status"] == "failed"
    assert result["external_evidence_status"] == "failed"
    assert result["stopping_reason"] == "all_sources_failed"
    assert result["answer"] == "Transparent limitation summary."
    assert "SECRET_NCBI_KEY" not in str(result)
    assert "SECRET_SERPER_KEY" not in str(result)


def test_sanitizes_patient_context_and_raw_message_echo_preserving_query(monkeypatch):
    ctx_marker = "SYNTH_CTX_MARKER_Q8V2"
    nested_marker = "SYNTH_NESTED_MRN_44P1"
    raw_msg = "SYNTH_RAW_MSG_ALPHA: patient asks about metformin and type 2 diabetes."

    recorded = _patch_fake_crew(
        monkeypatch,
        [
            {
                "Clarifier": (
                    f"Echoed context: {ctx_marker} and {nested_marker}.\n"
                    f"Raw msg: {raw_msg}\n"
                    "Email: synth.patient@example.com MRN: 99887766\n"
                    "Clinical summary: Adult concern regarding metformin for type 2 diabetes.\n"
                    "RESEARCH_QUERY: type 2 diabetes metformin"
                ),
            },
            {
                "RAG Analyzer": f"Analysis referencing {ctx_marker} and metformin trials.",
                "Evidence Scanner": "Reviewed PubMed evidence quality.",
                "Data Fusion": f"Summary on metformin for type 2 diabetes. Avoid {nested_marker}.",
                "Adaptive Optimizer": '{"status": "STOP", "reason": "Covered."}',
            },
        ],
    )

    pubmed = _FakePubMedClient({"type 2 diabetes metformin": [_pubmed_article("38763510")]})
    serper = _FakeSerperClient({})
    pipeline = RetrievalPipeline(
        config=RetrievalPipelineConfig(enable_qdrant=False, enable_pubmed=True, enable_serper=False),
        pubmed_client=pubmed,
        serper_client=serper,
    )

    result = orchestrator.run_clinical_support(
        message=raw_msg,
        patient_context={"note": ctx_marker, "nested": {"tags": [nested_marker]}},
        retrieval_pipeline=pipeline,
        privacy_validator=lambda q: True,
    )

    # De-identified research query preserved and used for PubMed.
    assert pubmed.queries == ["type 2 diabetes metformin"]

    # Downstream agents did not receive raw echoed context marker or raw message.
    downstream_clarified = recorded[1]["inputs"]["clarified_summary"]
    assert ctx_marker not in downstream_clarified
    assert nested_marker not in downstream_clarified
    assert raw_msg not in downstream_clarified
    assert "synth.patient@example.com" not in downstream_clarified

    # Returned response and all agent_outputs redact sensitive markers while preserving useful summary.
    serialized = json.dumps(result)
    assert ctx_marker not in serialized
    assert nested_marker not in serialized
    assert raw_msg not in serialized
    assert "synth.patient@example.com" not in serialized
    assert "99887766" not in serialized
    assert "metformin for type 2 diabetes" in result["answer"]
    assert "Clinical summary: Adult concern regarding metformin" in result["agent_outputs"]["clinical_text_clarifier"]


def test_blocks_external_retrieval_if_clarifier_leaks_patient_context_into_query(monkeypatch):
    ctx_marker = "SYNTH_LEAKED_QUERY_CTX_77"
    _patch_fake_crew(
        monkeypatch,
        [
            {"Clarifier": f"RESEARCH_QUERY: {ctx_marker} diabetes"},
            {
                "RAG Analyzer": "Skipped external retrieval.",
                "Evidence Scanner": "Blocked due to context leak.",
                "Data Fusion": "Safe response without external query.",
                "Adaptive Optimizer": '{"status": "STOP", "reason": "Blocked."}',
            },
        ],
    )

    pubmed = _FakePubMedClient({})
    serper = _FakeSerperClient({})
    pipeline = RetrievalPipeline(
        config=RetrievalPipelineConfig(enable_qdrant=False, enable_pubmed=True, enable_serper=True),
        pubmed_client=pubmed,
        serper_client=serper,
    )

    result = orchestrator.run_clinical_support(
        message="Diabetes research question.",
        patient_context={"identifier": ctx_marker},
        retrieval_pipeline=pipeline,
        privacy_validator=lambda q: True,
    )

    assert pubmed.queries == []
    assert serper.queries == []
    assert result["external_evidence_status"] == "blocked_privacy"
    assert result["stopping_reason"] == "blocked_privacy"
    assert ctx_marker not in json.dumps(result)
