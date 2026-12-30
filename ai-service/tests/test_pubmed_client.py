import json
from urllib.error import URLError
from urllib.parse import parse_qs, urlparse

import pytest

from ai_service.pubmed_client import (
    EFETCH_URL,
    ESEARCH_URL,
    RATE_LIMIT_NO_KEY_RPS,
    RATE_LIMIT_WITH_KEY_RPS,
    PubMedClient,
    PubMedClientError,
    PubMedConfig,
    get_pubmed_config,
)


class _FakeClock:
    def __init__(self, start: float = 0.0):
        self.now = start
        self.sleeps: list[float] = []

    def monotonic(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self.now += seconds


class _MockTransport:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls: list[dict] = []

    def __call__(self, url: str, headers: dict[str, str], timeout: float):
        self.calls.append({"url": url, "headers": dict(headers), "timeout": timeout})
        if not self.responses:
            raise AssertionError("Unexpected extra HTTP request")
        item = self.responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def _esearch_response(
    pmids: list[str],
    *,
    count: int | None = None,
    retstart: int = 0,
    retmax: int = 20,
):
    payload = {
        "esearchresult": {
            "count": str(len(pmids) if count is None else count),
            "retstart": str(retstart),
            "retmax": str(retmax),
            "idlist": pmids,
        }
    }
    return 200, {"content-type": "application/json"}, json.dumps(payload).encode("utf-8")


_SAMPLE_EFETCH_XML = b"""<?xml version="1.0" ?>
<PubmedArticleSet>
  <PubmedArticle>
    <MedlineCitation>
      <PMID Version="1">12345678</PMID>
      <Article>
        <Journal>
          <JournalIssue>
            <PubDate>
              <Year>2024</Year>
              <Month>Mar</Month>
              <Day>5</Day>
            </PubDate>
          </JournalIssue>
          <Title>Journal of Clinical Endocrinology</Title>
        </Journal>
        <ArticleTitle>Effect of <i>metformin</i> on HbA1c levels.</ArticleTitle>
        <Abstract>
          <AbstractText Label="BACKGROUND" NlmCategory="BACKGROUND">Type 2 diabetes requires glycemic control.</AbstractText>
          <AbstractText Label="RESULTS" NlmCategory="RESULTS">Mean HbA1c decreased by 0.8&#177;0.2% (p &lt; 0.01).</AbstractText>
        </Abstract>
        <AuthorList>
          <Author>
            <LastName>Patel</LastName>
            <ForeName>Asha</ForeName>
          </Author>
          <Author>
            <CollectiveName>Diabetes Research Consortium</CollectiveName>
          </Author>
        </AuthorList>
      </Article>
    </MedlineCitation>
    <PubmedData>
      <ArticleIdList>
        <ArticleId IdType="pubmed">12345678</ArticleId>
        <ArticleId IdType="doi">10.1000/jce.2024.001</ArticleId>
      </ArticleIdList>
    </PubmedData>
  </PubmedArticle>
  <PubmedArticle>
    <MedlineCitation>
      <PMID Version="1">87654321</PMID>
      <Article>
        <Journal>
          <JournalIssue>
            <PubDate>
              <MedlineDate>2023 Winter</MedlineDate>
            </PubDate>
          </JournalIssue>
        </Journal>
        <ArticleTitle>Editorial note without abstract.</ArticleTitle>
      </Article>
      <MedlineJournalInfo>
        <MedlineTA>Lancet Notes</MedlineTA>
      </MedlineJournalInfo>
    </MedlineCitation>
  </PubmedArticle>
</PubmedArticleSet>
"""


def test_get_pubmed_config_reads_optional_env_vars(monkeypatch):
    monkeypatch.delenv("NCBI_EMAIL", raising=False)
    monkeypatch.delenv("NCBI_API_KEY", raising=False)
    cfg_no_key = get_pubmed_config()
    assert cfg_no_key.email is None
    assert cfg_no_key.api_key is None
    assert cfg_no_key.requests_per_second == RATE_LIMIT_NO_KEY_RPS
    assert "MediBridge-Research-AI" in cfg_no_key.user_agent

    monkeypatch.setenv("NCBI_EMAIL", "research@example.org")
    monkeypatch.setenv("NCBI_API_KEY", "secret-ncbi-key-123")
    cfg_with_key = get_pubmed_config()
    assert cfg_with_key.email == "research@example.org"
    assert cfg_with_key.api_key == "secret-ncbi-key-123"
    assert cfg_with_key.requests_per_second == RATE_LIMIT_WITH_KEY_RPS
    assert "research@example.org" in cfg_with_key.user_agent
    # API key must never appear in repr or User-Agent.
    assert "secret-ncbi-key-123" not in repr(cfg_with_key)
    assert "secret-ncbi-key-123" not in cfg_with_key.user_agent


@pytest.mark.parametrize(
    "kwargs",
    [
        {"tool": ""},
        {"user_agent": "   "},
        {"timeout_seconds": 0},
        {"timeout_seconds": True},
        {"max_retries": -1},
        {"max_retries": False},
        {"retry_backoff_seconds": 0},
        {"default_retmax": 0},
        {"default_retmax": 150, "max_retmax": 100},
        {"fetch_batch_size": 0},
        {"fetch_batch_size": 250},
        {"requests_per_second": 4.0},  # Exceeds 3 req/s without API key
        {"api_key": "k", "requests_per_second": 11.0},  # Exceeds 10 req/s with API key
    ],
)
def test_pubmed_config_rejects_invalid_values(kwargs):
    with pytest.raises(ValueError):
        PubMedConfig(**kwargs)


def test_search_supports_pagination_date_filters_and_user_agent():
    clock = _FakeClock()
    transport = _MockTransport(
        [_esearch_response(["12345678", "87654321"], count=25, retstart=10, retmax=2)]
    )
    client = PubMedClient(
        config=PubMedConfig(
            email="research@example.org",
            api_key="my-ncbi-key",
            timeout_seconds=9.5,
        ),
        transport=transport,
        sleep_fn=clock.sleep,
        monotonic_fn=clock.monotonic,
    )

    result = client.search(
        "type 2 diabetes metformin",
        retmax=2,
        retstart=10,
        mindate="2020/01/01",
        maxdate="2025/12/31",
        sort="pub_date",
    )

    assert result.pmids == ("12345678", "87654321")
    assert result.total_count == 25
    assert result.retstart == 10
    assert result.retmax == 2
    assert result.has_more is True
    assert result.next_retstart == 12
    assert result.metadata["mindate"] == "2020/01/01"
    assert result.metadata["maxdate"] == "2025/12/31"
    assert result.metadata["datetype"] == "pdat"
    assert result.metadata["sort"] == "pub_date"

    call = transport.calls[0]
    parsed = urlparse(call["url"])
    qs = parse_qs(parsed.query)
    assert call["url"].startswith(ESEARCH_URL)
    assert call["timeout"] == 9.5
    assert "MediBridge-Research-AI" in call["headers"]["User-Agent"]
    assert qs["db"] == ["pubmed"]
    assert qs["retmode"] == ["json"]
    assert qs["term"] == ["type 2 diabetes metformin"]
    assert qs["retmax"] == ["2"]
    assert qs["retstart"] == ["10"]
    assert qs["mindate"] == ["2020/01/01"]
    assert qs["maxdate"] == ["2025/12/31"]
    assert qs["api_key"] == ["my-ncbi-key"]
    assert qs["email"] == ["research@example.org"]

    serialized = result.to_dict()
    assert serialized["next_retstart"] == 12
    assert serialized["pmids"] == ["12345678", "87654321"]


def test_search_handles_empty_results():
    client = PubMedClient(
        transport=_MockTransport([_esearch_response([], count=0, retstart=0, retmax=10)]),
        sleep_fn=_FakeClock().sleep,
        monotonic_fn=_FakeClock().monotonic,
    )
    result = client.search("very rare nonmatching query")
    assert result.pmids == ()
    assert result.total_count == 0
    assert result.has_more is False
    assert result.next_retstart is None


def test_fetch_articles_parses_structured_abstract_and_missing_fields():
    clock = _FakeClock()
    transport = _MockTransport(
        [(200, {"content-type": "application/xml"}, _SAMPLE_EFETCH_XML)]
    )
    client = PubMedClient(
        config=PubMedConfig(fetch_batch_size=10),
        transport=transport,
        sleep_fn=clock.sleep,
        monotonic_fn=clock.monotonic,
    )

    articles = client.fetch_articles(["12345678", "87654321", "12345678", "99999999"])
    # Missing PMID 99999999 is omitted rather than fabricated; duplicate 12345678 deduped.
    assert len(articles) == 2

    qs = parse_qs(urlparse(transport.calls[0]["url"]).query)
    assert transport.calls[0]["url"].startswith(EFETCH_URL)
    assert qs["id"] == ["12345678,87654321,99999999"]

    first, second = articles
    assert first.pmid == "12345678"
    assert first.title == "Effect of metformin on HbA1c levels."
    assert first.journal == "Journal of Clinical Endocrinology"
    assert first.publication_date == "2024-03-05"
    assert first.authors == ("Asha Patel", "Diabetes Research Consortium")
    assert first.doi == "10.1000/jce.2024.001"
    assert first.has_abstract is True
    assert len(first.abstract_sections) == 2
    assert first.abstract_sections[0].label == "BACKGROUND"
    assert first.abstract_sections[1].label == "RESULTS"
    assert "0.8±0.2%" in first.abstract
    assert first.metadata["is_structured_abstract"] is True
    assert first.metadata["section_labels"] == ["BACKGROUND", "RESULTS"]

    # Mutating to_dict() metadata must not alter stored metadata.
    as_dict = first.to_dict()
    as_dict["metadata"]["authors"].append("Mutated")
    assert first.metadata["authors"] == ["Asha Patel", "Diabetes Research Consortium"]

    # Compatible with ingestion.DocumentChunk for embedding/indexing pipeline.
    chunk = first.to_document_chunk()
    assert chunk.document_name == "PMID_12345678"
    assert chunk.source == "pubmed"
    assert chunk.page_number == 1
    assert "metformin" in chunk.text
    assert chunk.metadata["source_metadata"]["doi"] == "10.1000/jce.2024.001"

    # Second article has missing abstract, missing authors, missing DOI, and MedlineDate.
    assert second.pmid == "87654321"
    assert second.title == "Editorial note without abstract."
    assert second.journal == "Lancet Notes"
    assert second.publication_date == "2023 Winter"
    assert second.authors == ()
    assert second.doi is None
    assert second.abstract == ""
    assert second.abstract_sections == ()
    assert second.has_abstract is False
    assert second.metadata["is_structured_abstract"] is False


def test_fetch_articles_batches_and_returns_empty_for_no_pmids():
    clock = _FakeClock()
    transport = _MockTransport(
        [
            (200, {}, b"<PubmedArticleSet/>"),
            (200, {}, b"<PubmedArticleSet/>"),
        ]
    )
    client = PubMedClient(
        config=PubMedConfig(fetch_batch_size=2),
        transport=transport,
        sleep_fn=clock.sleep,
        monotonic_fn=clock.monotonic,
    )

    assert client.fetch_articles([]) == []
    assert transport.calls == []

    assert client.fetch_articles(["1", "2", "3"]) == []
    assert len(transport.calls) == 2
    assert parse_qs(urlparse(transport.calls[0]["url"]).query)["id"] == ["1,2"]
    assert parse_qs(urlparse(transport.calls[1]["url"]).query)["id"] == ["3"]


def test_rate_limiting_enforces_minimum_interval_between_requests():
    clock = _FakeClock()
    transport = _MockTransport(
        [_esearch_response(["1"]), _esearch_response(["2"])]
    )
    # Without API key: max 3 req/s -> min interval ~0.333s.
    client = PubMedClient(
        config=PubMedConfig(api_key=None),
        transport=transport,
        sleep_fn=clock.sleep,
        monotonic_fn=clock.monotonic,
    )

    client.search("asthma")
    client.search("copd")
    assert len(clock.sleeps) == 1
    assert clock.sleeps[0] == pytest.approx(1.0 / 3.0, rel=1e-4)


def test_retries_transient_429_5xx_and_timeout_then_succeeds():
    clock = _FakeClock()
    transport = _MockTransport(
        [
            (429, {"retry-after": "1.5"}, b""),
            (503, {}, b""),
            TimeoutError("internal socket timeout"),
            _esearch_response(["12345678"]),
        ]
    )
    client = PubMedClient(
        config=PubMedConfig(
            api_key="super-secret-key",
            max_retries=3,
            retry_backoff_seconds=0.25,
            requests_per_second=10.0,
        ),
        transport=transport,
        sleep_fn=clock.sleep,
        monotonic_fn=clock.monotonic,
    )

    result = client.search("hypertension")
    assert result.pmids == ("12345678",)
    assert len(transport.calls) == 4
    assert 1.5 in clock.sleeps


def test_sanitizes_errors_for_http_timeout_network_and_malformed_xml():
    secret_key = "SUPER_SECRET_API_KEY"
    sensitive_query = "UNIQUE_QUERY_TOKEN"

    # Exhausted 429 retries -> sanitized rate_limited error.
    clock = _FakeClock()
    client_429 = PubMedClient(
        config=PubMedConfig(api_key=secret_key, max_retries=1, retry_backoff_seconds=0.1),
        transport=_MockTransport([(429, {}, b""), (429, {}, b"")]),
        sleep_fn=clock.sleep,
        monotonic_fn=clock.monotonic,
    )
    with pytest.raises(PubMedClientError) as err_429:
        client_429.search(sensitive_query)
    assert err_429.value.code == "rate_limited"
    assert err_429.value.status_code == 429
    assert secret_key not in str(err_429.value)
    assert sensitive_query not in str(err_429.value)

    # Non-retryable 400 -> fails immediately without retry.
    transport_400 = _MockTransport([(400, {}, b"")])
    client_400 = PubMedClient(
        config=PubMedConfig(api_key=secret_key, max_retries=3),
        transport=transport_400,
        sleep_fn=clock.sleep,
        monotonic_fn=clock.monotonic,
    )
    with pytest.raises(PubMedClientError) as err_400:
        client_400.search(sensitive_query)
    assert err_400.value.code == "http_error"
    assert err_400.value.status_code == 400
    assert len(transport_400.calls) == 1

    # Timeout exhausted -> sanitized timeout error.
    client_timeout = PubMedClient(
        config=PubMedConfig(api_key=secret_key, max_retries=0),
        transport=_MockTransport([TimeoutError(f"{secret_key} {sensitive_query}")]),
        sleep_fn=clock.sleep,
        monotonic_fn=clock.monotonic,
    )
    with pytest.raises(PubMedClientError) as err_timeout:
        client_timeout.search(sensitive_query)
    assert err_timeout.value.code == "timeout"
    assert secret_key not in str(err_timeout.value)
    assert sensitive_query not in str(err_timeout.value)

    # Network failure -> sanitized network_error.
    client_net = PubMedClient(
        config=PubMedConfig(api_key=secret_key, max_retries=0),
        transport=_MockTransport([URLError(f"{secret_key} {sensitive_query}")]),
        sleep_fn=clock.sleep,
        monotonic_fn=clock.monotonic,
    )
    with pytest.raises(PubMedClientError) as err_net:
        client_net.search(sensitive_query)
    assert err_net.value.code == "network_error"
    assert secret_key not in str(err_net.value)
    assert sensitive_query not in str(err_net.value)

    # Malformed JSON from ESearch.
    client_bad_json = PubMedClient(
        transport=_MockTransport([(200, {}, b"{not-json")]),
        sleep_fn=clock.sleep,
        monotonic_fn=clock.monotonic,
    )
    with pytest.raises(PubMedClientError) as err_json:
        client_bad_json.search("asthma")
    assert err_json.value.code == "malformed_response"

    # Malformed XML from EFetch.
    client_bad_xml = PubMedClient(
        transport=_MockTransport([(200, {}, b"<PubmedArticleSet><broken>")]),
        sleep_fn=clock.sleep,
        monotonic_fn=clock.monotonic,
    )
    with pytest.raises(PubMedClientError) as err_xml:
        client_bad_xml.fetch_articles(["12345678"])
    assert err_xml.value.code == "malformed_xml"


def test_validates_queries_dates_pagination_sort_and_pmids():
    client = PubMedClient(
        transport=_MockTransport([]),
        sleep_fn=_FakeClock().sleep,
        monotonic_fn=_FakeClock().monotonic,
    )

    for bad_query in ("", "   ", None, 123):
        with pytest.raises(PubMedClientError) as err:
            client.search(bad_query)  # type: ignore[arg-type]
        assert err.value.code == "invalid_query"

    for bad_kwargs in (
        {"retmax": 0},
        {"retmax": 101},
        {"retmax": True},
        {"retstart": -1},
        {"retstart": False},
    ):
        with pytest.raises(PubMedClientError) as err:
            client.search("diabetes", **bad_kwargs)
        assert err.value.code == "invalid_pagination"

    for bad_dates in (
        {"mindate": "2024-01-01"},
        {"maxdate": "invalid"},
        {"mindate": "2025/01/01", "maxdate": "2024/01/01"},
    ):
        with pytest.raises(PubMedClientError) as err:
            client.search("diabetes", **bad_dates)
        assert err.value.code == "invalid_date_filter"

    with pytest.raises(PubMedClientError) as sort_err:
        client.search("diabetes", sort="unknown")
    assert sort_err.value.code == "invalid_sort"

    for bad_pmids in ("12345", ["abc"], ["0"], ["-1"], [True], [None]):
        with pytest.raises(PubMedClientError) as pmid_err:
            client.fetch_articles(bad_pmids)  # type: ignore[arg-type]
        assert pmid_err.value.code == "invalid_pmid"


@pytest.mark.parametrize(
    ("mindate", "maxdate"),
    [
        ("2024", "2025"),
        ("2024/02", "2024/03"),
        ("2024/02/29", "2024/03/01"),
        ("2000/02/29", "2000/03/01"),
        ("2024/01/01", "2024/12/31"),
    ],
)
def test_search_accepts_valid_calendar_and_leap_year_dates(mindate, maxdate):
    clock = _FakeClock()
    client = PubMedClient(
        transport=_MockTransport([_esearch_response(["12345678"])]),
        sleep_fn=clock.sleep,
        monotonic_fn=clock.monotonic,
    )
    result = client.search("diabetes", mindate=mindate, maxdate=maxdate)
    assert result.pmids == ("12345678",)
    assert result.metadata["mindate"] == mindate
    assert result.metadata["maxdate"] == maxdate


@pytest.mark.parametrize(
    "bad_date",
    [
        "2024/02/31",
        "2023/02/29",
        "1900/02/29",
        "2024/04/31",
        "2024/06/31",
        "2024/09/31",
        "2024/11/31",
        "2024/13/01",
        "0000/01/01",
        "0000/01",
        "0000",
    ],
)
def test_search_rejects_impossible_calendar_dates(bad_date):
    clock = _FakeClock()
    transport = _MockTransport([])
    client = PubMedClient(
        transport=transport,
        sleep_fn=clock.sleep,
        monotonic_fn=clock.monotonic,
    )

    with pytest.raises(PubMedClientError) as min_err:
        client.search("diabetes", mindate=bad_date)
    assert min_err.value.code == "invalid_date_filter"

    with pytest.raises(PubMedClientError) as max_err:
        client.search("diabetes", maxdate=bad_date)
    assert max_err.value.code == "invalid_date_filter"

    assert transport.calls == []
