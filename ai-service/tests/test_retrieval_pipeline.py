import pytest

from ai_service.adaptive_retrieval import (
    DECISION_NEED_MORE_EVIDENCE,
    DECISION_STOP,
    EvaluationDecision,
)
from ai_service.embeddings import EmbeddingError
from ai_service.pubmed_client import (
    AbstractSection,
    PubMedArticle,
    PubMedClientError,
    PubMedSearchResult,
)
from ai_service.retrieval_pipeline import (
    SOURCE_PUBMED,
    SOURCE_QDRANT,
    SOURCE_WEB_SEARCH,
    PrivacyCheckResult,
    RetrievalPipeline,
    RetrievalPipelineConfig,
    RetrievalPipelineError,
)
from ai_service.serper_client import (
    SerperClientError,
    SerperSearchItem,
    SerperSearchResult,
)
from ai_service.vector_store import CollectionInfo, SearchResult, VectorStoreError


class _FakeEmbedder:
    def __init__(self, *, vector=(1.0, 0.0, 0.0, 0.0), fail: Exception | None = None):
        self.vector = vector
        self.fail = fail
        self.calls: list[list[str]] = []

    def embed_texts(self, texts):
        self.calls.append(list(texts))
        if self.fail:
            raise self.fail
        return [self.vector for _ in texts]


class _FakeVectorStore:
    def __init__(
        self,
        *,
        results: list[SearchResult] | None = None,
        points_count: int = 1,
        fail_info: Exception | None = None,
        fail_search: Exception | None = None,
    ):
        self.results = results if results is not None else []
        self.points_count = points_count
        self.fail_info = fail_info
        self.fail_search = fail_search
        self.search_calls: list[dict] = []

    def get_collection_info(self):
        if self.fail_info:
            raise self.fail_info
        return CollectionInfo(
            name="test_collection",
            vector_size=4,
            distance="cosine",
            points_count=self.points_count,
            status="green",
        )

    def search(self, query_vector, **kwargs):
        self.search_calls.append({"query_vector": query_vector, **kwargs})
        if self.fail_search:
            raise self.fail_search
        return list(self.results)


class _FakePubMedClient:
    def __init__(self, responses: dict[str, list[PubMedArticle] | Exception]):
        self.responses = responses
        self.calls: list[str] = []

    def search(self, query: str, **kwargs):
        self.calls.append(query)
        outcome = self.responses.get(query, [])
        if isinstance(outcome, Exception):
            raise outcome
        pmids = tuple(a.pmid for a in outcome)
        return PubMedSearchResult(
            pmids=pmids,
            total_count=len(pmids),
            retstart=0,
            retmax=kwargs.get("retmax", 5),
            metadata={"source": "pubmed"},
        )

    def fetch_articles(self, pmids):
        articles = []
        for outcome in self.responses.values():
            if isinstance(outcome, Exception):
                continue
            for article in outcome:
                if article.pmid in pmids and article not in articles:
                    articles.append(article)
        return articles


class _FakeSerperClient:
    def __init__(self, responses: dict[str, list[SerperSearchItem] | Exception]):
        self.responses = responses
        self.calls: list[str] = []

    def search(self, query: str, **kwargs):
        self.calls.append(query)
        outcome = self.responses.get(query, [])
        if isinstance(outcome, Exception):
            raise outcome
        return SerperSearchResult(
            query=query,
            effective_query=query,
            results=tuple(outcome),
            source_type="web_search",
            clinically_validated=False,
            metadata={"source": "serper"},
        )


def _qdrant_hit(
    *,
    chunk_id: str = "mb-q1",
    document_name: str = "diabetes_guideline.pdf",
    page_number: int = 2,
    text: str = "Metformin is recommended as initial pharmacologic therapy.",
    source: str = "who_guidelines",
    score: float = 0.91,
    source_metadata: dict | None = None,
    document_metadata: dict | None = None,
) -> SearchResult:
    return SearchResult(
        point_id="00000000-0000-0000-0000-000000000001",
        chunk_id=chunk_id,
        score=score,
        document_name=document_name,
        page_number=page_number,
        text=text,
        source=source,
        embedding_model="pritamdeka/S-PubMedBert-MS-MARCO",
        source_metadata=source_metadata if source_metadata is not None else {"corpus": "guidelines"},
        metadata={"document_metadata": document_metadata} if document_metadata else {},
    )


def _pubmed_article(pmid: str, *, doi: str | None = None, title: str = "PubMed RCT") -> PubMedArticle:
    return PubMedArticle(
        pmid=pmid,
        title=title,
        abstract="Randomized controlled trial summary.",
        abstract_sections=(AbstractSection(label="ABSTRACT", text="Randomized controlled trial summary."),),
        authors=("Asha Patel",),
        journal="Diabetes Journal",
        publication_date="2024-07",
        doi=doi,
        metadata={"source": "pubmed", "pmid": pmid, "has_abstract": True},
    )


def _serper_item(title: str, url: str, *, domain: str = "who.int") -> SerperSearchItem:
    return SerperSearchItem(
        title=title,
        url=url,
        snippet="Web guideline snippet.",
        domain=domain,
        position=1,
        query="diabetes",
        metadata={"source": "serper", "source_type": "web_search"},
    )


def test_qdrant_only_retrieval_preserves_metadata_without_fabricating_fields():
    embedder = _FakeEmbedder(vector=(0.5, 0.5, 0.0, 0.0))
    store = _FakeVectorStore(
        results=[
            _qdrant_hit(
                document_metadata={"title": "Clinical Diabetes Guide"},
                source_metadata={"corpus": "who"},
            )
        ],
        points_count=10,
    )
    pipeline = RetrievalPipeline(
        config=RetrievalPipelineConfig(
            enable_qdrant=True,
            enable_pubmed=False,
            enable_serper=False,
            qdrant_limit=3,
            qdrant_score_threshold=0.7,
        ),
        embedder=embedder,
        vector_store=store,
    )

    result = pipeline.retrieve("type 2 diabetes metformin")

    assert embedder.calls == [["type 2 diabetes metformin"]]
    assert store.search_calls[0]["limit"] == 3
    assert store.search_calls[0]["score_threshold"] == 0.7
    assert result.total_evidence_count == 1
    assert result.stopping_reason == "evaluator_not_provided"
    assert len(result.evidence_by_source[SOURCE_QDRANT]) == 1
    assert result.evidence_by_source[SOURCE_PUBMED] == ()
    assert result.evidence_by_source[SOURCE_WEB_SEARCH] == ()

    item = result.evidence[0]
    assert item.source_type == SOURCE_QDRANT
    assert item.title == "Clinical Diabetes Guide"
    assert item.pmid is None
    assert item.doi is None
    assert item.journal is None
    assert item.publication_date is None
    assert item.peer_reviewed is None
    assert item.clinically_validated is False
    assert item.metadata["document_name"] == "diabetes_guideline.pdf"
    assert item.metadata["page_number"] == 2
    assert item.metadata["score"] == pytest.approx(0.91)
    assert item.metadata["source_metadata"] == {"corpus": "who"}


def test_pubmed_only_and_serper_only_modes():
    pubmed = _FakePubMedClient({"diabetes": [_pubmed_article("11111111")]})
    serper = _FakeSerperClient({"diabetes": [_serper_item("WHO", "https://who.int/diabetes")]})

    pub_only = RetrievalPipeline(
        config=RetrievalPipelineConfig(enable_qdrant=False, enable_pubmed=True, enable_serper=False),
        pubmed_client=pubmed,
        serper_client=serper,
    )
    pub_res = pub_only.retrieve("diabetes")
    assert len(pub_res.evidence_by_source[SOURCE_PUBMED]) == 1
    assert pub_res.evidence_by_source[SOURCE_QDRANT] == ()
    assert serper.calls == []

    serp_only = RetrievalPipeline(
        config=RetrievalPipelineConfig(enable_qdrant=False, enable_pubmed=False, enable_serper=True),
        pubmed_client=pubmed,
        serper_client=serper,
    )
    serp_res = serp_only.retrieve("diabetes")
    assert len(serp_res.evidence_by_source[SOURCE_WEB_SEARCH]) == 1
    assert serp_res.evidence_by_source[SOURCE_QDRANT] == ()
    assert len(pubmed.calls) == 1  # unchanged


def test_combined_three_source_retrieval_and_cross_source_deduplication():
    embedder = _FakeEmbedder()
    store = _FakeVectorStore(
        results=[
            # Duplicate of PubMed 12345678 (should lose to live PubMed record)
            _qdrant_hit(
                chunk_id="mb-dup",
                document_name="PMID_12345678",
                source_metadata={"pmid": "12345678"},
            ),
            # Unique local guideline chunk
            _qdrant_hit(
                chunk_id="mb-local",
                document_name="clinic_protocol.pdf",
                text="Local clinic glycemic screening protocol.",
            ),
        ]
    )
    pubmed = _FakePubMedClient(
        {"diabetes": [_pubmed_article("12345678", doi="10.1000/x")]}
    )
    serper = _FakeSerperClient(
        {
            "diabetes": [
                # Duplicate URL of PubMed 12345678
                _serper_item(
                    "PubMed Mirror",
                    "https://pubmed.ncbi.nlm.nih.gov/12345678/",
                    domain="pubmed.ncbi.nlm.nih.gov",
                ),
                # Unique web result
                _serper_item(
                    "WHO Diabetes",
                    "https://www.who.int/diabetes",
                    domain="who.int",
                ),
            ]
        }
    )

    pipeline = RetrievalPipeline(
        embedder=embedder,
        vector_store=store,
        pubmed_client=pubmed,
        serper_client=serper,
        evaluator=lambda q, ev, it: EvaluationDecision(DECISION_STOP, "Sufficient."),
    )
    result = pipeline.retrieve("diabetes")

    assert result.total_evidence_count == 3
    assert result.duplicate_count == 2
    assert len(result.evidence_by_source[SOURCE_PUBMED]) == 1
    assert len(result.evidence_by_source[SOURCE_QDRANT]) == 1
    assert len(result.evidence_by_source[SOURCE_WEB_SEARCH]) == 1
    assert result.evidence_by_source[SOURCE_PUBMED][0].pmid == "12345678"
    assert result.evidence_by_source[SOURCE_QDRANT][0].metadata["document_name"] == "clinic_protocol.pdf"
    assert result.stopping_reason == "evaluator_stop"
    assert {s.source: s.status for s in result.source_statuses} == {
        SOURCE_QDRANT: "ok",
        SOURCE_PUBMED: "ok",
        SOURCE_WEB_SEARCH: "ok",
    }

    serialized = result.to_dict()
    assert serialized["total_evidence_count"] == 3
    assert serialized["duplicate_count"] == 2
    assert set(serialized["evidence_by_source"].keys()) == {
        SOURCE_QDRANT,
        SOURCE_PUBMED,
        SOURCE_WEB_SEARCH,
    }


def test_handles_empty_collection_and_qdrant_or_embedding_failure():
    pubmed = _FakePubMedClient({"diabetes": [_pubmed_article("11111111")]})
    serper = _FakeSerperClient({"diabetes": []})

    # Empty Qdrant collection -> graceful empty status without loading embedder, PubMed still succeeds.
    empty_embedder = _FakeEmbedder()
    empty_pipeline = RetrievalPipeline(
        embedder=empty_embedder,
        vector_store=_FakeVectorStore(points_count=0),
        pubmed_client=pubmed,
        serper_client=serper,
    )
    empty_res = empty_pipeline.retrieve("diabetes")
    statuses = {s.source: s.status for s in empty_res.source_statuses}
    assert statuses[SOURCE_QDRANT] == "empty"
    assert statuses[SOURCE_PUBMED] == "ok"
    assert empty_res.total_evidence_count == 1
    assert empty_embedder.calls == []

    # Missing collection -> graceful empty status.
    missing_pipeline = RetrievalPipeline(
        embedder=_FakeEmbedder(),
        vector_store=_FakeVectorStore(
            fail_info=VectorStoreError("collection_not_found", "Configured Qdrant collection does not exist.")
        ),
        pubmed_client=pubmed,
        serper_client=serper,
    )
    missing_res = missing_pipeline.retrieve("diabetes")
    assert {s.source: s.status for s in missing_res.source_statuses}[SOURCE_QDRANT] == "empty"

    # Qdrant connection failure -> failed status, PubMed still succeeds.
    conn_fail_pipeline = RetrievalPipeline(
        embedder=_FakeEmbedder(),
        vector_store=_FakeVectorStore(
            fail_info=VectorStoreError("connection_failed", "Failed to initialize local Qdrant storage.")
        ),
        pubmed_client=pubmed,
        serper_client=serper,
    )
    conn_res = conn_fail_pipeline.retrieve("diabetes")
    conn_statuses = {s.source: s.status for s in conn_res.source_statuses}
    assert conn_statuses[SOURCE_QDRANT] == "failed"
    assert conn_statuses[SOURCE_PUBMED] == "ok"
    assert conn_res.total_evidence_count == 1

    # Embedding failure -> failed Qdrant status without breaking external retrieval.
    emb_fail_pipeline = RetrievalPipeline(
        embedder=_FakeEmbedder(fail=EmbeddingError("model_load_failed", "Failed to load model.")),
        vector_store=_FakeVectorStore(results=[_qdrant_hit()]),
        pubmed_client=pubmed,
        serper_client=serper,
    )
    emb_res = emb_fail_pipeline.retrieve("diabetes")
    assert {s.source: s.status for s in emb_res.source_statuses}[SOURCE_QDRANT] == "failed"
    assert emb_res.total_evidence_count == 1


def test_external_sources_fail_while_qdrant_succeeds():
    pipeline = RetrievalPipeline(
        embedder=_FakeEmbedder(),
        vector_store=_FakeVectorStore(results=[_qdrant_hit()]),
        pubmed_client=_FakePubMedClient(
            {"diabetes": PubMedClientError("network_error", "Failed to communicate with NCBI E-utilities.")}
        ),
        serper_client=_FakeSerperClient(
            {"diabetes": SerperClientError("missing_api_key", "SERPER_API_KEY is not configured.")}
        ),
    )
    result = pipeline.retrieve("diabetes")

    assert result.total_evidence_count == 1
    assert result.stopping_reason == "external_sources_failed"
    statuses = {s.source: s.status for s in result.source_statuses}
    assert statuses == {
        SOURCE_QDRANT: "ok",
        SOURCE_PUBMED: "failed",
        SOURCE_WEB_SEARCH: "failed",
    }


def test_privacy_callback_blocks_initial_and_follow_up_queries():
    embedder = _FakeEmbedder()
    store = _FakeVectorStore(results=[_qdrant_hit()])
    pubmed = _FakePubMedClient({"safe query": [_pubmed_article("11111111")]})
    serper = _FakeSerperClient({})

    pipeline = RetrievalPipeline(
        config=RetrievalPipelineConfig(max_iterations=2),
        embedder=embedder,
        vector_store=store,
        pubmed_client=pubmed,
        serper_client=serper,
        privacy_validator=lambda q: PrivacyCheckResult(allowed="PATIENT_NAME" not in q, reason="phi"),
    )

    # Initial query rejected before any retrieval runs.
    with pytest.raises(RetrievalPipelineError) as err:
        pipeline.retrieve("PATIENT_NAME diabetes")
    assert err.value.code == "privacy_check_rejected"
    assert "PATIENT_NAME" not in str(err.value)
    assert embedder.calls == []
    assert pubmed.calls == []

    # Follow-up query rejected before sending to external services.
    def bad_followup_eval(query, evidence, iteration):
        return EvaluationDecision(
            DECISION_NEED_MORE_EVIDENCE,
            reason="Refine.",
            next_query="PATIENT_NAME followup",
        )

    with pytest.raises(RetrievalPipelineError) as followup_err:
        pipeline.retrieve("safe query", evaluator=bad_followup_eval)
    assert followup_err.value.code == "privacy_check_rejected"
    assert "PATIENT_NAME" not in str(followup_err.value)
    assert pubmed.calls == ["safe query"]


def test_adaptive_iterations_avoid_duplicate_qdrant_work():
    embedder = _FakeEmbedder()
    store = _FakeVectorStore(results=[_qdrant_hit()])
    pubmed = _FakePubMedClient(
        {
            "initial": [_pubmed_article("11111111")],
            "refined": [_pubmed_article("22222222")],
        }
    )
    serper = _FakeSerperClient({})

    seen_counts: list[int] = []

    def evaluator(query, evidence, iteration):
        seen_counts.append(len(evidence))
        if iteration == 1:
            return EvaluationDecision(
                DECISION_NEED_MORE_EVIDENCE,
                reason="More studies.",
                next_query="refined",
            )
        return EvaluationDecision(DECISION_STOP, reason="Done.")

    pipeline = RetrievalPipeline(
        config=RetrievalPipelineConfig(max_iterations=3),
        embedder=embedder,
        vector_store=store,
        pubmed_client=pubmed,
        serper_client=serper,
        evaluator=evaluator,
    )
    result = pipeline.retrieve("initial")

    # Qdrant embedded & searched only once despite 2 external iterations.
    assert len(embedder.calls) == 1
    assert len(store.search_calls) == 1
    assert result.iterations_completed == 2
    assert result.evaluator_requested_more_evidence is True
    assert result.stopping_reason == "evaluator_stop"
    # Evaluator saw combined local (1) + external (1, then 2) evidence.
    assert seen_counts == [2, 3]
    assert result.total_evidence_count == 3


def test_sanitizes_unexpected_errors_and_invalid_query():
    pipeline = RetrievalPipeline(
        embedder=_FakeEmbedder(fail=RuntimeError("SECRET_EMBED_ERROR")),
        vector_store=_FakeVectorStore(),
        pubmed_client=_FakePubMedClient({}),
        serper_client=_FakeSerperClient({}),
    )

    with pytest.raises(RetrievalPipelineError) as bad_q:
        pipeline.retrieve("   ")
    assert bad_q.value.code == "invalid_query"

    res = pipeline.retrieve("valid query")
    q_status = next(s for s in res.source_statuses if s.source == SOURCE_QDRANT)
    assert q_status.status == "failed"
    assert q_status.error_code == "unexpected_error"
    assert "SECRET_EMBED_ERROR" not in (q_status.error_message or "")


def test_qdrant_evidence_uses_standard_validated_constructor():
    from ai_service.evidence import EvidenceError, EvidenceItem
    from ai_service.retrieval_pipeline import _qdrant_result_to_evidence

    hit = _qdrant_hit(
        document_name="guideline.pdf",
        page_number=5,
        text="  Blood pressure monitoring recommendation.  ",
        score=0.88,
        source_metadata={"corpus": "who"},
    )
    item = _qdrant_result_to_evidence(hit, retrieved_at="2026-12-30T12:00:00+00:00")
    assert isinstance(item, EvidenceItem)
    assert item.source_type == "qdrant"
    assert item.content == "Blood pressure monitoring recommendation."
    assert item.metadata["point_id"] == hit.point_id
    assert item.metadata["chunk_id"] == hit.chunk_id
    assert item.metadata["page_number"] == 5
    assert item.metadata["score"] == pytest.approx(0.88)
    assert item.metadata["embedding_model"] == hit.embedding_model

    # Standard validation rejects empty title & content.
    bad_hit = _qdrant_hit(document_name="", text="", source="")
    with pytest.raises(EvidenceError) as err:
        _qdrant_result_to_evidence(bad_hit)
    assert err.value.code == "empty_evidence"
