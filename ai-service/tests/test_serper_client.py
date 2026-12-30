import json
from urllib.error import URLError

import pytest

from ai_service.serper_client import (
    SERPER_SEARCH_URL,
    TRUSTED_MEDICAL_DOMAINS,
    SerperClient,
    SerperClientError,
    SerperConfig,
    get_serper_config,
)


class _MockTransport:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls: list[dict] = []

    def __call__(self, url: str, headers: dict[str, str], body: bytes, timeout: float):
        self.calls.append(
            {
                "url": url,
                "headers": dict(headers),
                "payload": json.loads(body.decode("utf-8")),
                "timeout": timeout,
            }
        )
        if not self.responses:
            raise AssertionError("Unexpected extra HTTP request")
        item = self.responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def _ok_response(organic: list[dict]):
    return (
        200,
        {"content-type": "application/json"},
        json.dumps({"organic": organic}).encode("utf-8"),
    )


def test_get_serper_config_reads_env_and_hides_api_key(monkeypatch):
    monkeypatch.delenv("SERPER_API_KEY", raising=False)
    empty_cfg = get_serper_config()
    assert empty_cfg.api_key is None

    monkeypatch.setenv("SERPER_API_KEY", "serper-secret-key-999")
    cfg = get_serper_config()
    assert cfg.api_key == "serper-secret-key-999"
    assert "serper-secret-key-999" not in repr(cfg)
    assert "serper-secret-key-999" not in cfg.user_agent


@pytest.mark.parametrize(
    "kwargs",
    [
        {"endpoint": "http://insecure.example.com/search"},
        {"default_num_results": 0},
        {"default_num_results": 50, "max_num_results": 10},
        {"default_num_results": True},
        {"default_country": "usa"},
        {"default_language": "english"},
        {"timeout_seconds": 0},
        {"timeout_seconds": False},
        {"max_retries": -1},
        {"retry_backoff_seconds": 0},
        {"user_agent": "   "},
    ],
)
def test_serper_config_rejects_invalid_values(kwargs):
    with pytest.raises(ValueError):
        SerperConfig(**kwargs)


def test_search_returns_multiple_structured_web_results():
    transport = _MockTransport(
        [
            _ok_response(
                [
                    {
                        "title": "WHO Diabetes Fact Sheet",
                        "link": "https://www.who.int/news-room/fact-sheets/detail/diabetes",
                        "snippet": "Overview of diabetes prevalence and management.",
                        "position": 1,
                        "date": "2024-11-14",
                    },
                    {
                        "title": "NIH Metformin Summary",
                        "link": "https://medlineplus.gov/druginfo/meds/a696005.html",
                        "snippet": "General patient information about metformin.",
                        "position": 2,
                    },
                ]
            )
        ]
    )
    client = SerperClient(
        config=SerperConfig(
            api_key="serper-test-key",
            timeout_seconds=12.0,
            default_country="in",
            default_language="en",
        ),
        transport=transport,
        sleep_fn=lambda _: None,
    )

    result = client.search("type 2 diabetes metformin", num_results=5)

    assert len(transport.calls) == 1
    call = transport.calls[0]
    assert call["url"] == SERPER_SEARCH_URL
    assert call["timeout"] == 12.0
    assert call["headers"]["X-API-KEY"] == "serper-test-key"
    assert call["payload"] == {
        "q": "type 2 diabetes metformin",
        "num": 5,
        "gl": "in",
        "hl": "en",
    }

    assert result.query == "type 2 diabetes metformin"
    assert result.source_type == "web_search"
    assert result.clinically_validated is False
    assert len(result.results) == 2

    first, second = result.results
    assert first.title == "WHO Diabetes Fact Sheet"
    assert first.domain == "who.int"
    assert first.position == 1
    assert first.query == "type 2 diabetes metformin"
    assert first.peer_reviewed is False
    assert first.clinically_validated is False
    assert first.metadata["published_date"] == "2024-11-14"
    assert "Not peer-reviewed" in first.metadata["disclaimer"]

    assert second.domain == "medlineplus.gov"
    assert second.position == 2
    assert second.metadata["published_date"] is None

    # Mutating serialized metadata must not affect stored metadata.
    as_dict = result.to_dict()
    as_dict["results"][0]["metadata"]["domain"] = "mutated"
    assert first.metadata["domain"] == "who.int"


def test_search_handles_missing_fields_gracefully():
    transport = _MockTransport(
        [
            _ok_response(
                [
                    {"link": "https://www.cdc.gov/diabetes/"},
                    {"title": "No link or snippet entry"},
                    "skip-non-dict-entry",
                ]
            )
        ]
    )
    client = SerperClient(
        config=SerperConfig(api_key="test-key"),
        transport=transport,
        sleep_fn=lambda _: None,
    )

    result = client.search("diabetes overview")
    assert len(result.results) == 2
    assert result.results[0].title == ""
    assert result.results[0].snippet == ""
    assert result.results[0].domain == "cdc.gov"
    assert result.results[0].position == 1

    assert result.results[1].url == ""
    assert result.results[1].domain == ""
    assert result.results[1].position == 2


def test_domain_restrictions_build_site_filter_and_prevent_spoofing():
    transport = _MockTransport(
        [
            _ok_response(
                [
                    {
                        "title": "WHO Page",
                        "link": "https://iris.who.int/handle/123",
                        "snippet": "Trusted subdomain.",
                        "position": 1,
                    },
                    {
                        "title": "Spoofed Domain",
                        "link": "https://fakewho.int/article",
                        "snippet": "Must be filtered out.",
                        "position": 2,
                    },
                    {
                        "title": "Unrelated Blog",
                        "link": "https://example-blog.com/post",
                        "snippet": "Must be filtered out.",
                        "position": 3,
                    },
                ]
            )
        ]
    )
    client = SerperClient(
        config=SerperConfig(api_key="test-key"),
        transport=transport,
        sleep_fn=lambda _: None,
    )

    result = client.search(
        "hypertension guideline",
        allowed_domains=["www.who.int", "nih.gov"],
    )

    sent_query = transport.calls[0]["payload"]["q"]
    assert "site:who.int" in sent_query
    assert "site:nih.gov" in sent_query
    assert result.allowed_domains == ("who.int", "nih.gov")
    assert [item.domain for item in result.results] == ["iris.who.int"]
    assert "who.int" in TRUSTED_MEDICAL_DOMAINS


def test_validates_missing_api_key_queries_limits_locales_and_domains():
    transport = _MockTransport([])
    no_key_client = SerperClient(
        config=SerperConfig(api_key=None),
        transport=transport,
        sleep_fn=lambda _: None,
    )
    with pytest.raises(SerperClientError) as key_err:
        no_key_client.search("hypertension")
    assert key_err.value.code == "missing_api_key"
    assert transport.calls == []

    client = SerperClient(
        config=SerperConfig(api_key="test-key", max_num_results=20),
        transport=transport,
        sleep_fn=lambda _: None,
    )

    for bad_query in ("", "   ", None, 42):
        with pytest.raises(SerperClientError) as err:
            client.search(bad_query)  # type: ignore[arg-type]
        assert err.value.code == "invalid_query"

    for bad_limit in (0, -1, 21, True):
        with pytest.raises(SerperClientError) as err:
            client.search("asthma", num_results=bad_limit)  # type: ignore[arg-type]
        assert err.value.code == "invalid_limit"

    with pytest.raises(SerperClientError) as country_err:
        client.search("asthma", country="invalid")
    assert country_err.value.code == "invalid_locale"

    with pytest.raises(SerperClientError) as lang_err:
        client.search("asthma", language="123")
    assert lang_err.value.code == "invalid_locale"

    for bad_domains in ("who.int", ["https://who.int"], ["not a domain"], [""]):
        with pytest.raises(SerperClientError) as dom_err:
            client.search("asthma", allowed_domains=bad_domains)  # type: ignore[arg-type]
        assert dom_err.value.code == "invalid_domain"

    assert transport.calls == []


def test_retries_transient_429_5xx_and_timeout_then_succeeds():
    sleeps: list[float] = []
    transport = _MockTransport(
        [
            (429, {"retry-after": "1.2"}, b""),
            (502, {}, b""),
            TimeoutError("temporary timeout"),
            _ok_response([{"title": "OK", "link": "https://nih.gov/a", "snippet": "ok"}]),
        ]
    )
    client = SerperClient(
        config=SerperConfig(
            api_key="test-key",
            max_retries=3,
            retry_backoff_seconds=0.25,
        ),
        transport=transport,
        sleep_fn=sleeps.append,
    )

    result = client.search("asthma")
    assert len(result.results) == 1
    assert len(transport.calls) == 4
    assert 1.2 in sleeps
    assert 0.5 in sleeps


def test_sanitizes_errors_for_http_timeout_network_and_malformed_json():
    secret = "SUPER_SECRET_SERPER_KEY"
    query = "UNIQUE_QUERY_CONTENT"

    # Exhausted 429
    client_429 = SerperClient(
        config=SerperConfig(api_key=secret, max_retries=1, retry_backoff_seconds=0.1),
        transport=_MockTransport([(429, {}, b""), (429, {}, b"")]),
        sleep_fn=lambda _: None,
    )
    with pytest.raises(SerperClientError) as err_429:
        client_429.search(query)
    assert err_429.value.code == "rate_limited"
    assert err_429.value.status_code == 429
    assert secret not in str(err_429.value)
    assert query not in str(err_429.value)

    # Exhausted 5xx
    client_500 = SerperClient(
        config=SerperConfig(api_key=secret, max_retries=0),
        transport=_MockTransport([(503, {}, b"")]),
        sleep_fn=lambda _: None,
    )
    with pytest.raises(SerperClientError) as err_500:
        client_500.search(query)
    assert err_500.value.code == "server_error"
    assert err_500.value.status_code == 503

    # Non-retryable 401 fails immediately
    transport_401 = _MockTransport([(401, {}, b"")])
    client_401 = SerperClient(
        config=SerperConfig(api_key=secret, max_retries=3),
        transport=transport_401,
        sleep_fn=lambda _: None,
    )
    with pytest.raises(SerperClientError) as err_401:
        client_401.search(query)
    assert err_401.value.code == "http_error"
    assert err_401.value.status_code == 401
    assert len(transport_401.calls) == 1

    # Timeout
    client_timeout = SerperClient(
        config=SerperConfig(api_key=secret, max_retries=0),
        transport=_MockTransport([TimeoutError(f"{secret} {query}")]),
        sleep_fn=lambda _: None,
    )
    with pytest.raises(SerperClientError) as err_timeout:
        client_timeout.search(query)
    assert err_timeout.value.code == "timeout"
    assert secret not in str(err_timeout.value)
    assert query not in str(err_timeout.value)

    # Network error
    client_net = SerperClient(
        config=SerperConfig(api_key=secret, max_retries=0),
        transport=_MockTransport([URLError(f"{secret} {query}")]),
        sleep_fn=lambda _: None,
    )
    with pytest.raises(SerperClientError) as err_net:
        client_net.search(query)
    assert err_net.value.code == "network_error"
    assert secret not in str(err_net.value)
    assert query not in str(err_net.value)

    # Malformed JSON
    for bad_body in (b"{broken", b"[]", b'{"organic": "not-a-list"}'):
        client_bad = SerperClient(
            config=SerperConfig(api_key=secret, max_retries=0),
            transport=_MockTransport([(200, {}, bad_body)]),
            sleep_fn=lambda _: None,
        )
        with pytest.raises(SerperClientError) as err_json:
            client_bad.search(query)
        assert err_json.value.code == "malformed_response"
