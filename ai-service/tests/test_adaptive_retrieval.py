import pytest

from ai_service.adaptive_retrieval import (
    DECISION_NEED_MORE_EVIDENCE,
    DECISION_STOP,
    AdaptiveRetrievalConfig,
    AdaptiveRetrievalError,
    AdaptiveRetriever,
    EvaluationDecision,
)
from ai_service.pubmed_client import (
    AbstractSection,
    PubMedArticle,
    PubMedClientError,
    PubMedSearchResult,
)
from ai_service.serper_client import (
    SerperClientError,
    SerperSearchItem,
    SerperSearchResult,
)


def _pubmed_article(
    pmid: str,
    *,
    title: str = "Sample PubMed study",
    abstract: str = "Randomized clinical trial summary.",
    doi: str | None = None,
) -> PubMedArticle:
    return PubMedArticle(
        pmid=pmid,
        title=title,
        abstract=abstract,
        abstract_sections=(AbstractSection(label="ABSTRACT", text=abstract),),
        authors=("Asha Patel",),
        journal="Journal of Clinical Research",
        publication_date="2024-06",
        doi=doi,
        metadata={"source": "pubmed", "pmid": pmid, "has_abstract": True},
    )


def _serper_item(
    title: str,
    url: str,
    *,
    snippet: str = "Web overview snippet.",
    domain: str = "who.int",
    position: int = 1,
    query: str = "diabetes",
) -> SerperSearchItem:
    return SerperSearchItem(
        title=title,
        url=url,
        snippet=snippet,
        domain=domain,
        position=position,
        query=query,
        metadata={
            "source": "serper",
            "source_type": "web_search",
            "peer_reviewed": False,
            "clinically_validated": False,
        },
    )


class _FakePubMedClient:
    def __init__(self, responses: dict[str, list[PubMedArticle] | Exception]):
        self.responses = responses
        self.search_calls: list[dict] = []
        self.fetch_calls: list[list[str]] = []

    def search(self, query: str, **kwargs):
        self.search_calls.append({"query": query, **kwargs})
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
        self.fetch_calls.append(list(pmids))
        matched = []
        by_pmid = {}
        for outcome in self.responses.values():
            if isinstance(outcome, Exception):
                continue
            for article in outcome:
                by_pmid.setdefault(article.pmid, []).append(article)
        for pmid in pmids:
            items = by_pmid.get(pmid)
            if items:
                matched.append(items.pop(0))
        return matched


class _FakeSerperClient:
    def __init__(self, responses: dict[str, list[SerperSearchItem] | Exception]):
        self.responses = responses
        self.search_calls: list[dict] = []

    def search(self, query: str, **kwargs):
        self.search_calls.append({"query": query, **kwargs})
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


@pytest.mark.parametrize(
    "kwargs",
    [
        {"max_iterations": 0},
        {"max_iterations": 11},
        {"max_iterations": True},
        {"pubmed_retmax": 0},
        {"pubmed_retmax": 101},
        {"serper_num_results": 0},
        {"serper_num_results": False},
        {"enable_pubmed": False, "enable_serper": False},
        {"serper_allowed_domains": "who.int"},
        {"serper_allowed_domains": [""]},
    ],
)
def test_config_rejects_invalid_values(kwargs):
    with pytest.raises(ValueError):
        AdaptiveRetrievalConfig(**kwargs)


def test_pubmed_only_retrieval_and_provenance():
    pubmed = _FakePubMedClient(
        {
            "diabetes metformin": [
                _pubmed_article("11111111", doi="10.1000/a"),
            ]
        }
    )
    serper = _FakeSerperClient({})

    retriever = AdaptiveRetriever(
        config=AdaptiveRetrievalConfig(enable_pubmed=True, enable_serper=False, pubmed_retmax=3),
        pubmed_client=pubmed,
        serper_client=serper,
    )
    result = retriever.retrieve("diabetes metformin")

    assert result.original_query == "diabetes metformin"
    assert result.iterations_completed == 1
    assert result.stopping_reason == "evaluator_not_provided"
    assert result.evaluator_requested_more_evidence is False
    assert len(result.evidence) == 1
    assert result.evidence[0].source_type == "pubmed"
    assert result.evidence[0].pmid == "11111111"
    assert result.evidence[0].peer_reviewed is None
    assert result.evidence[0].clinically_validated is False
    assert serper.search_calls == []
    assert pubmed.search_calls[0]["retmax"] == 3
    statuses = {s.source: s.status for s in result.source_statuses}
    assert statuses == {"pubmed": "ok", "web_search": "skipped"}


def test_serper_only_retrieval():
    pubmed = _FakePubMedClient({})
    serper = _FakeSerperClient(
        {
            "diabetes overview": [
                _serper_item("WHO Diabetes", "https://www.who.int/diabetes"),
            ]
        }
    )

    retriever = AdaptiveRetriever(
        config=AdaptiveRetrievalConfig(
            enable_pubmed=False,
            enable_serper=True,
            serper_num_results=4,
            serper_allowed_domains=("who.int",),
        ),
        pubmed_client=pubmed,
        serper_client=serper,
    )
    result = retriever.retrieve("diabetes overview")

    assert len(result.evidence) == 1
    assert result.evidence[0].source_type == "web_search"
    assert result.evidence[0].peer_reviewed is False
    assert result.evidence[0].clinically_validated is False
    assert pubmed.search_calls == []
    assert serper.search_calls[0]["num_results"] == 4
    assert serper.search_calls[0]["allowed_domains"] == ("who.int",)
    statuses = {s.source: s.status for s in result.source_statuses}
    assert statuses == {"pubmed": "skipped", "web_search": "ok"}


def test_combined_retrieval_deduplicates_pmid_doi_and_normalized_url():
    pubmed = _FakePubMedClient(
        {
            "q1": [
                _pubmed_article("12345678", doi="10.1000/Trial.1"),
                _pubmed_article("12345678", doi="10.1000/Trial.1"),  # dup PMID
                _pubmed_article("22222222", doi="https://doi.org/10.1000/trial.1"),  # dup DOI
            ]
        }
    )
    serper = _FakeSerperClient(
        {
            "q1": [
                # Duplicate URL matching PubMed article 12345678 (with tracking param + www)
                _serper_item(
                    "PubMed Mirror",
                    "https://www.pubmed.ncbi.nlm.nih.gov/12345678/?utm_source=test",
                    domain="pubmed.ncbi.nlm.nih.gov",
                ),
                # Unique web search hit
                _serper_item(
                    "WHO Fact Sheet",
                    "https://www.who.int/diabetes/",
                    domain="who.int",
                ),
                # Duplicate of WHO Fact Sheet with different trailing slash / query order / utm
                _serper_item(
                    "WHO Fact Sheet Copy",
                    "https://who.int/diabetes?gclid=abc123#section",
                    domain="who.int",
                ),
            ]
        }
    )

    retriever = AdaptiveRetriever(
        pubmed_client=pubmed,
        serper_client=serper,
        evaluator=lambda q, ev, it: EvaluationDecision(DECISION_STOP, "Enough for check."),
    )
    result = retriever.retrieve("q1")

    assert result.stopping_reason == "evaluator_stop"
    assert len(result.evidence) == 2
    assert result.evidence[0].source_type == "pubmed"
    assert result.evidence[0].pmid == "12345678"
    assert result.evidence[1].source_type == "web_search"
    assert result.evidence[1].source_name == "who.int"
    assert result.metadata["pubmed_count"] == 1
    assert result.metadata["web_search_count"] == 1
    assert result.metadata["duplicates_removed"] == 4
    assert "Evidence quantity does not establish clinical quality" in result.metadata["notice"]

    serialized = result.to_dict()
    assert len(serialized["evidence"]) == 2
    assert serialized["stopping_reason"] == "evaluator_stop"


def test_multiple_iterations_need_more_evidence_then_stop():
    pubmed = _FakePubMedClient(
        {
            "initial query": [_pubmed_article("11111111")],
            "refined follow-up": [_pubmed_article("22222222")],
        }
    )
    serper = _FakeSerperClient(
        {
            "initial query": [_serper_item("Web 1", "https://who.int/1")],
            "refined follow-up": [_serper_item("Web 2", "https://cdc.gov/2", domain="cdc.gov")],
        }
    )

    decisions = [
        EvaluationDecision(
            DECISION_NEED_MORE_EVIDENCE,
            reason="Need newer outcome data.",
            next_query="refined follow-up",
        ),
        EvaluationDecision(
            DECISION_STOP,
            reason="Coverage acceptable for review.",
        ),
    ]
    seen_iterations: list[tuple[str, int, int]] = []

    def evaluator(query, evidence, iteration):
        seen_iterations.append((query, len(evidence), iteration))
        return decisions[iteration - 1]

    retriever = AdaptiveRetriever(
        config=AdaptiveRetrievalConfig(max_iterations=3),
        pubmed_client=pubmed,
        serper_client=serper,
        evaluator=evaluator,
    )
    result = retriever.retrieve("initial query")

    assert result.iterations_completed == 2
    assert result.stopping_reason == "evaluator_stop"
    assert result.evaluator_requested_more_evidence is True
    assert len(result.evidence) == 4
    assert seen_iterations == [
        ("initial query", 2, 1),
        ("refined follow-up", 4, 2),
    ]
    assert result.metadata["queries_executed"] == ["initial query", "refined follow-up"]


def test_enforces_max_iterations_and_prevents_repeated_queries():
    pubmed = _FakePubMedClient(
        {
            "q1": [_pubmed_article("11111111")],
            "q2": [_pubmed_article("22222222")],
        }
    )
    serper = _FakeSerperClient({})

    # Max iterations enforced even if evaluator keeps asking for more.
    max_retriever = AdaptiveRetriever(
        config=AdaptiveRetrievalConfig(max_iterations=2),
        pubmed_client=pubmed,
        serper_client=serper,
        evaluator=lambda q, ev, it: EvaluationDecision(
            DECISION_NEED_MORE_EVIDENCE,
            reason="Keep searching.",
            next_query=f"q{it + 1}",
        ),
    )
    max_result = max_retriever.retrieve("q1")
    assert max_result.iterations_completed == 2
    assert max_result.stopping_reason == "max_iterations_reached"
    assert max_result.evaluator_requested_more_evidence is True

    # Repeated query (case/whitespace normalized) stops the loop.
    repeat_retriever = AdaptiveRetriever(
        config=AdaptiveRetrievalConfig(max_iterations=3),
        pubmed_client=pubmed,
        serper_client=serper,
        evaluator=lambda q, ev, it: EvaluationDecision(
            DECISION_NEED_MORE_EVIDENCE,
            reason="Looping query.",
            next_query="  Q1  ",
        ),
    )
    repeat_result = repeat_retriever.retrieve("q1")
    assert repeat_result.iterations_completed == 1
    assert repeat_result.stopping_reason == "repeated_query"

    # Missing follow-up query stops the loop cleanly.
    missing_q_retriever = AdaptiveRetriever(
        config=AdaptiveRetrievalConfig(max_iterations=3),
        pubmed_client=pubmed,
        serper_client=serper,
        evaluator=lambda q, ev, it: EvaluationDecision(
            DECISION_NEED_MORE_EVIDENCE,
            reason="Need more but no query.",
            next_query=None,
        ),
    )
    missing_q_result = missing_q_retriever.retrieve("q1")
    assert missing_q_result.iterations_completed == 1
    assert missing_q_result.stopping_reason == "missing_follow_up_query"


def test_one_source_failure_preserves_results_from_other_source():
    pubmed = _FakePubMedClient(
        {
            "hypertension": PubMedClientError(
                "rate_limited",
                "NCBI E-utilities rate limit exceeded.",
            )
        }
    )
    serper = _FakeSerperClient(
        {
            "hypertension": [
                _serper_item("CDC Hypertension", "https://cdc.gov/htn", domain="cdc.gov")
            ]
        }
    )

    retriever = AdaptiveRetriever(
        pubmed_client=pubmed,
        serper_client=serper,
    )
    result = retriever.retrieve("hypertension")

    assert len(result.evidence) == 1
    assert result.evidence[0].source_type == "web_search"
    status_map = {s.source: s for s in result.source_statuses}
    assert status_map["pubmed"].status == "failed"
    assert status_map["pubmed"].error_code == "rate_limited"
    assert status_map["web_search"].status == "ok"


def test_both_sources_failing_sanitizes_unexpected_errors():
    pubmed = _FakePubMedClient(
        {"SECRET_QUERY": RuntimeError("SUPER_SECRET_API_KEY_123")}
    )
    serper = _FakeSerperClient(
        {"SECRET_QUERY": SerperClientError("missing_api_key", "SERPER_API_KEY is not configured.")}
    )

    retriever = AdaptiveRetriever(pubmed_client=pubmed, serper_client=serper)
    result = retriever.retrieve("SECRET_QUERY")

    assert result.stopping_reason == "all_sources_failed"
    assert result.evidence == ()
    status_map = {s.source: s for s in result.source_statuses}
    assert status_map["pubmed"].status == "failed"
    assert status_map["pubmed"].error_code == "unexpected_error"
    assert "SUPER_SECRET_API_KEY_123" not in (status_map["pubmed"].error_message or "")
    assert "SECRET_QUERY" not in (status_map["pubmed"].error_message or "")
    assert status_map["web_search"].status == "failed"
    assert status_map["web_search"].error_code == "missing_api_key"


def test_handles_empty_results_and_invalid_inputs():
    retriever = AdaptiveRetriever(
        pubmed_client=_FakePubMedClient({}),
        serper_client=_FakeSerperClient({}),
    )

    empty_res = retriever.retrieve("rare nonmatching topic")
    assert empty_res.evidence == ()
    assert empty_res.iterations_completed == 1
    assert {s.status for s in empty_res.source_statuses} == {"empty"}

    for bad_query in ("", "   ", None, 42):
        with pytest.raises(AdaptiveRetrievalError) as err:
            retriever.retrieve(bad_query)  # type: ignore[arg-type]
        assert err.value.code == "invalid_query"

    with pytest.raises(AdaptiveRetrievalError) as bad_decision:
        EvaluationDecision("MAYBE")
    assert bad_decision.value.code == "invalid_decision"

    def crashing_evaluator(query, evidence, iteration):
        raise RuntimeError("SENSITIVE_EVALUATOR_SECRET")

    with pytest.raises(AdaptiveRetrievalError) as eval_err:
        retriever.retrieve("topic", evaluator=crashing_evaluator)
    assert eval_err.value.code == "evaluator_failed"
    assert "SENSITIVE_EVALUATOR_SECRET" not in str(eval_err.value)

    with pytest.raises(AdaptiveRetrievalError) as bad_return:
        retriever.retrieve("topic", evaluator=lambda q, ev, it: "STOP")  # type: ignore[return-value]
    assert bad_return.value.code == "invalid_decision"
