import pytest

from ai_service.evidence import (
    EvidenceError,
    EvidenceItem,
    from_pubmed_article,
    from_serper_item,
)
from ai_service.pubmed_client import AbstractSection, PubMedArticle
from ai_service.serper_client import WEB_SEARCH_DISCLAIMER, SerperSearchItem


def test_from_pubmed_article_preserves_identifiers_and_does_not_assume_peer_review():
    raw_meta = {
        "source": "pubmed",
        "pmid": "38763510",
        "has_abstract": True,
        "is_structured_abstract": True,
        "section_labels": ["BACKGROUND", "RESULTS"],
        "tags": ["diabetes"],
    }
    article = PubMedArticle(
        pmid="38763510",
        title="Metformin and glycemic control in type 2 diabetes",
        abstract="BACKGROUND: Trial summary.\n\nRESULTS: HbA1c decreased by 0.8%.",
        abstract_sections=(
            AbstractSection(label="BACKGROUND", text="Trial summary.", nlm_category="BACKGROUND"),
            AbstractSection(label="RESULTS", text="HbA1c decreased by 0.8%.", nlm_category="RESULTS"),
        ),
        authors=("Asha Patel", "Rohan Mehta"),
        journal="Diabetes & metabolism journal",
        publication_date="2024-07",
        doi="10.4093/dmj.2023.0077",
        metadata=raw_meta,
    )

    item = from_pubmed_article(article, retrieved_at="2026-12-30T10:00:00+00:00")

    # Mutating original metadata must not affect EvidenceItem metadata.
    raw_meta["tags"].append("mutated")

    assert item.evidence_id.startswith("ev-")
    assert "38763510" not in item.evidence_id
    assert item.title == "Metformin and glycemic control in type 2 diabetes"
    assert "HbA1c decreased by 0.8%" in item.content
    assert item.source_name == "pubmed"
    assert item.source_type == "pubmed"
    assert item.url == "https://pubmed.ncbi.nlm.nih.gov/38763510/"
    assert item.pmid == "38763510"
    assert item.doi == "10.4093/dmj.2023.0077"
    assert item.authors == ("Asha Patel", "Rohan Mehta")
    assert item.publication_date == "2024-07"
    assert item.journal == "Diabetes & metabolism journal"
    # PubMed-indexed articles must NOT automatically be marked peer-reviewed or validated.
    assert item.peer_reviewed is None
    assert item.clinically_validated is False
    assert item.retrieved_at == "2026-12-30T10:00:00+00:00"
    assert item.metadata["tags"] == ["diabetes"]
    assert len(item.metadata["abstract_sections"]) == 2


def test_from_pubmed_article_handles_missing_optional_metadata():
    article = PubMedArticle(
        pmid="87654321",
        title="Editorial note without abstract",
        abstract="",
        abstract_sections=(),
        authors=(),
        journal="",
        publication_date="",
        doi=None,
        metadata={"source": "pubmed", "has_abstract": False},
    )

    item = from_pubmed_article(article)

    assert item.pmid == "87654321"
    assert item.title == "Editorial note without abstract"
    assert item.content == ""
    assert item.doi is None
    assert item.authors == ()
    assert item.journal is None
    assert item.publication_date is None
    assert item.peer_reviewed is None
    assert item.clinically_validated is False
    assert item.retrieved_at is not None


def test_from_serper_item_classifies_as_unvalidated_web_search():
    raw_meta = {
        "source": "serper",
        "source_type": "web_search",
        "peer_reviewed": False,
        "clinically_validated": False,
        "published_date": "2024-11-14",
        "disclaimer": WEB_SEARCH_DISCLAIMER,
        "nested": {"flags": ["external"]},
    }
    search_item = SerperSearchItem(
        title="WHO Diabetes Fact Sheet",
        url="https://www.who.int/news-room/fact-sheets/detail/diabetes",
        snippet="Overview of diabetes prevalence and management.",
        domain="who.int",
        position=1,
        query="diabetes overview",
        metadata=raw_meta,
    )

    evidence = from_serper_item(search_item, retrieved_at="2026-12-30T10:05:00+00:00")

    raw_meta["nested"]["flags"].append("mutated")

    assert evidence.evidence_id.startswith("ev-")
    assert evidence.title == "WHO Diabetes Fact Sheet"
    assert evidence.content == "Overview of diabetes prevalence and management."
    assert evidence.source_name == "who.int"
    assert evidence.source_type == "web_search"
    assert evidence.url == "https://www.who.int/news-room/fact-sheets/detail/diabetes"
    assert evidence.doi is None
    assert evidence.pmid is None
    assert evidence.authors == ()
    assert evidence.publication_date == "2024-11-14"
    assert evidence.journal is None
    assert evidence.peer_reviewed is False
    assert evidence.clinically_validated is False
    assert evidence.retrieved_at == "2026-12-30T10:05:00+00:00"
    assert evidence.metadata["position"] == 1
    assert evidence.metadata["nested"]["flags"] == ["external"]


def test_from_serper_item_handles_missing_optional_fields_and_domain():
    search_item = SerperSearchItem(
        title="General health page",
        url="",
        snippet="",
        domain="",
        position=2,
        query="health info",
        metadata={},
    )

    evidence = from_serper_item(search_item)

    assert evidence.source_name == "serper"
    assert evidence.source_type == "web_search"
    assert evidence.url is None
    assert evidence.content == ""
    assert evidence.publication_date is None
    assert evidence.peer_reviewed is False
    assert evidence.clinically_validated is False


def test_serialization_and_metadata_isolation():
    item = EvidenceItem(
        evidence_id="ev-test-1",
        title="Sample study",
        content="Sample abstract text.",
        source_name="pubmed",
        source_type="pubmed",
        pmid="123456",
        doi="10.1000/test",
        authors=("Author One",),
        publication_date="2025-01",
        journal="Sample Journal",
        metadata={"nested": {"tags": ["renal"]}},
    )

    payload = item.to_dict()
    assert payload == {
        "evidence_id": "ev-test-1",
        "title": "Sample study",
        "content": "Sample abstract text.",
        "source_name": "pubmed",
        "source_type": "pubmed",
        "url": None,
        "doi": "10.1000/test",
        "pmid": "123456",
        "authors": ["Author One"],
        "publication_date": "2025-01",
        "journal": "Sample Journal",
        "peer_reviewed": None,
        "clinically_validated": False,
        "retrieved_at": None,
        "metadata": {"nested": {"tags": ["renal"]}},
    }

    # Mutating serialized dict must not alter stored EvidenceItem metadata.
    payload["metadata"]["nested"]["tags"].append("dict-mutated")
    payload["authors"].append("Author Two")
    assert item.metadata["nested"]["tags"] == ["renal"]
    assert item.authors == ("Author One",)


def test_rejects_invalid_evidence_missing_source_and_malformed_inputs():
    with pytest.raises(EvidenceError) as bad_pubmed:
        from_pubmed_article({"pmid": "123"})
    assert bad_pubmed.value.code == "invalid_input"

    with pytest.raises(EvidenceError) as bad_serper:
        from_serper_item("not-a-serper-item")
    assert bad_serper.value.code == "invalid_input"

    # Missing source_name / source_type.
    with pytest.raises(EvidenceError) as no_source_name:
        EvidenceItem(
            evidence_id="ev-1",
            title="Title",
            content="Body",
            source_name="   ",
            source_type="pubmed",
        )
    assert no_source_name.value.code == "missing_source"

    with pytest.raises(EvidenceError) as no_source_type:
        EvidenceItem(
            evidence_id="ev-1",
            title="Title",
            content="Body",
            source_name="pubmed",
            source_type="",
        )
    assert no_source_type.value.code == "missing_source"

    # Unsupported source_type.
    with pytest.raises(EvidenceError) as bad_source_type:
        EvidenceItem(
            evidence_id="ev-1",
            title="Title",
            content="Body",
            source_name="blog",
            source_type="random_blog",
        )
    assert bad_source_type.value.code == "invalid_source_type"

    # Empty title and content.
    with pytest.raises(EvidenceError) as empty_ev:
        EvidenceItem(
            evidence_id="ev-1",
            title="  ",
            content="",
            source_name="pubmed",
            source_type="pubmed",
        )
    assert empty_ev.value.code == "empty_evidence"

    # Web search result cannot be marked clinically validated.
    with pytest.raises(EvidenceError) as bad_val:
        EvidenceItem(
            evidence_id="ev-1",
            title="Web result",
            content="Snippet",
            source_name="example.com",
            source_type="web_search",
            clinically_validated=True,
        )
    assert bad_val.value.code == "invalid_validation_status"

    # Invalid PMID.
    with pytest.raises(EvidenceError) as bad_pmid:
        EvidenceItem(
            evidence_id="ev-1",
            title="Title",
            content="Body",
            source_name="pubmed",
            source_type="pubmed",
            pmid="NOT_NUMERIC",
        )
    assert bad_pmid.value.code == "invalid_pmid"

    # Invalid metadata type.
    with pytest.raises(EvidenceError) as bad_meta:
        EvidenceItem(
            evidence_id="ev-1",
            title="Title",
            content="Body",
            source_name="pubmed",
            source_type="pubmed",
            metadata=["invalid"],  # type: ignore[arg-type]
        )
    assert bad_meta.value.code == "invalid_metadata"

    # Invalid authors type.
    with pytest.raises(EvidenceError) as bad_authors:
        EvidenceItem(
            evidence_id="ev-1",
            title="Title",
            content="Body",
            source_name="pubmed",
            source_type="pubmed",
            authors="Single String Instead Of Sequence",  # type: ignore[arg-type]
        )
    assert bad_authors.value.code == "invalid_field"


def test_valid_qdrant_evidence_and_serialization():
    raw_meta = {
        "document_name": "diabetes_guideline.pdf",
        "page_number": 3,
        "score": 0.89,
        "source_metadata": {"tags": ["guideline"]},
    }
    item = EvidenceItem(
        evidence_id="ev-qdrant-1",
        title="  Diabetes Guideline  ",
        content="  Metformin first-line therapy.  ",
        source_name="who_guidelines",
        source_type="qdrant",
        pmid=" 12345678 ",
        doi=" 10.1000/test ",
        url=" https://example.org/guide ",
        authors=("  Clinical Group  ", ""),
        publication_date="  ",
        journal="",
        metadata=raw_meta,
    )

    raw_meta["source_metadata"]["tags"].append("mutated")

    # Standard dataclass __post_init__ normalization and deep copy ran.
    assert item.source_type == "qdrant"
    assert item.title == "Diabetes Guideline"
    assert item.content == "Metformin first-line therapy."
    assert item.pmid == "12345678"
    assert item.doi == "10.1000/test"
    assert item.url == "https://example.org/guide"
    assert item.authors == ("Clinical Group",)
    assert item.publication_date is None
    assert item.journal is None
    assert item.peer_reviewed is None
    assert item.clinically_validated is False
    assert item.metadata["source_metadata"]["tags"] == ["guideline"]

    serialized = item.to_dict()
    assert serialized["source_type"] == "qdrant"
    assert serialized["publication_date"] is None
    assert serialized["journal"] is None
    assert serialized["peer_reviewed"] is None
    assert serialized["clinically_validated"] is False
    serialized["metadata"]["source_metadata"]["tags"].append("dict-mutated")
    assert item.metadata["source_metadata"]["tags"] == ["guideline"]


def test_rejects_invalid_qdrant_evidence():
    # Empty title and content.
    with pytest.raises(EvidenceError) as empty_err:
        EvidenceItem(
            evidence_id="ev-q-empty",
            title="",
            content="   ",
            source_name="qdrant",
            source_type="qdrant",
        )
    assert empty_err.value.code == "empty_evidence"

    # Invalid PMID on Qdrant item.
    with pytest.raises(EvidenceError) as bad_pmid:
        EvidenceItem(
            evidence_id="ev-q-pmid",
            title="Local Doc",
            content="Content",
            source_name="qdrant",
            source_type="qdrant",
            pmid="INVALID",
        )
    assert bad_pmid.value.code == "invalid_pmid"

    # Invalid metadata type on Qdrant item.
    with pytest.raises(EvidenceError) as bad_meta:
        EvidenceItem(
            evidence_id="ev-q-meta",
            title="Local Doc",
            content="Content",
            source_name="qdrant",
            source_type="qdrant",
            metadata="not-a-dict",  # type: ignore[arg-type]
        )
    assert bad_meta.value.code == "invalid_metadata"

    # Missing source_name on Qdrant item.
    with pytest.raises(EvidenceError) as no_source:
        EvidenceItem(
            evidence_id="ev-q-src",
            title="Local Doc",
            content="Content",
            source_name="",
            source_type="qdrant",
        )
    assert no_source.value.code == "missing_source"
