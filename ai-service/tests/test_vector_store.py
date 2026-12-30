import math
from types import SimpleNamespace
import uuid

import pytest
from qdrant_client import models

from ai_service.embeddings import EmbeddedChunk
from ai_service.ingestion import DocumentChunk
from ai_service.vector_store import (
    DEFAULT_COLLECTION_NAME,
    QdrantVectorStore,
    VectorStoreConfig,
    VectorStoreError,
    get_vector_store_config,
)


def _make_embedded_chunk(
    *,
    chunk_id: str = "mb-0001",
    document_name: str = "guideline.pdf",
    page_number: int = 1,
    text: str = "Metformin is first-line therapy for type 2 diabetes.",
    source: str = "who_guidelines",
    vector: tuple[float, ...] = (1.0, 0.0, 0.0, 0.0),
    model_name: str = "pritamdeka/S-PubMedBert-MS-MARCO",
    source_metadata: dict | None = None,
) -> EmbeddedChunk:
    src_meta = (
        source_metadata
        if source_metadata is not None
        else {"corpus": "guidelines", "tags": ["endocrine"]}
    )
    chunk = DocumentChunk(
        chunk_id=chunk_id,
        text=text,
        document_name=document_name,
        page_number=page_number,
        chunk_index=0,
        page_chunk_index=0,
        source=source,
        total_pages=2,
        char_count=len(text),
        metadata={
            "document_name": document_name,
            "page_number": page_number,
            "source": source,
            "source_metadata": src_meta,
        },
    )
    return EmbeddedChunk(
        chunk=chunk,
        embedding=vector,
        dimension=len(vector),
        model_name=model_name,
        pooling="mean",
        normalized=True,
    )


class _FakeQdrantClient:
    """In-memory mock mimicking qdrant_client.QdrantClient behavior."""

    def __init__(self):
        self.collections: dict[str, dict] = {}
        self.created_calls: list[dict] = []
        self.upsert_calls: list[dict] = []
        self.query_calls: list[dict] = []
        self.delete_calls: list[dict] = []
        self.closed = False
        self.fail_on: str | None = None

    def _maybe_fail(self, op: str):
        if self.fail_on == op:
            raise RuntimeError("SENSITIVE_QDRANT_SECRET_OR_PATIENT_TEXT")

    def collection_exists(self, collection_name: str) -> bool:
        self._maybe_fail("collection_exists")
        return collection_name in self.collections

    def create_collection(self, collection_name: str, vectors_config):
        self._maybe_fail("create_collection")
        self.created_calls.append(
            {"collection_name": collection_name, "vectors_config": vectors_config}
        )
        self.collections[collection_name] = {
            "size": vectors_config.size,
            "distance": vectors_config.distance,
            "points": {},
            "status": models.CollectionStatus.GREEN,
        }

    def get_collection(self, collection_name: str):
        self._maybe_fail("get_collection")
        col = self.collections[collection_name]
        return SimpleNamespace(
            config=SimpleNamespace(
                params=SimpleNamespace(
                    vectors=SimpleNamespace(size=col["size"], distance=col["distance"])
                )
            ),
            points_count=len(col["points"]),
            status=col["status"],
        )

    def upsert(self, collection_name: str, points, wait=True):
        self._maybe_fail("upsert")
        self.upsert_calls.append(
            {"collection_name": collection_name, "points": list(points), "wait": wait}
        )
        col = self.collections[collection_name]
        for point in points:
            col["points"][point.id] = point

    @staticmethod
    def _matches_filter(payload: dict, query_filter) -> bool:
        if query_filter is None:
            return True
        for condition in query_filter.must or []:
            keys = condition.key.split(".")
            current = payload
            for k in keys:
                if not isinstance(current, dict) or k not in current:
                    return False
                current = current[k]
            if hasattr(condition.match, "value"):
                if current != condition.match.value:
                    return False
            elif hasattr(condition.match, "any"):
                if current not in condition.match.any:
                    return False
        return True

    @staticmethod
    def _cosine(a, b) -> float:
        dot = sum(x * y for x, y in zip(a, b))
        na = math.sqrt(sum(x * x for x in a))
        nb = math.sqrt(sum(y * y for y in b))
        if na == 0.0 or nb == 0.0:
            return 0.0
        return dot / (na * nb)

    def query_points(
        self,
        collection_name: str,
        query,
        query_filter=None,
        limit=10,
        score_threshold=None,
        with_payload=True,
        with_vectors=False,
    ):
        self._maybe_fail("query_points")
        self.query_calls.append(
            {
                "collection_name": collection_name,
                "query": list(query),
                "query_filter": query_filter,
                "limit": limit,
                "score_threshold": score_threshold,
            }
        )
        col = self.collections[collection_name]
        scored = []
        for point in col["points"].values():
            if not self._matches_filter(point.payload, query_filter):
                continue
            score = self._cosine(query, point.vector)
            if score_threshold is not None and score < score_threshold:
                continue
            scored.append(
                SimpleNamespace(
                    id=point.id,
                    score=score,
                    payload=point.payload if with_payload else None,
                )
            )
        scored.sort(key=lambda p: p.score, reverse=True)
        return SimpleNamespace(points=scored[:limit])

    def delete(self, collection_name: str, points_selector, wait=True):
        self._maybe_fail("delete")
        self.delete_calls.append(
            {
                "collection_name": collection_name,
                "points_selector": points_selector,
                "wait": wait,
            }
        )
        col = self.collections[collection_name]
        to_delete = [
            pid
            for pid, pt in col["points"].items()
            if self._matches_filter(pt.payload, points_selector.filter)
        ]
        for pid in to_delete:
            del col["points"][pid]

    def close(self):
        self.closed = True


def test_get_vector_store_config_uses_env_and_defaults(monkeypatch):
    monkeypatch.delenv("QDRANT_COLLECTION", raising=False)
    default_cfg = get_vector_store_config()
    assert default_cfg.collection_name == DEFAULT_COLLECTION_NAME
    assert default_cfg.vector_size == 768
    assert default_cfg.distance == "cosine"

    monkeypatch.setenv("QDRANT_COLLECTION", "custom_biomed_collection")
    custom_cfg = get_vector_store_config(vector_size=384, distance="dot")
    assert custom_cfg.collection_name == "custom_biomed_collection"
    assert custom_cfg.vector_size == 384
    assert custom_cfg.distance == "dot"


@pytest.mark.parametrize(
    "kwargs",
    [
        {"collection_name": ""},
        {"collection_name": "invalid name with spaces"},
        {"collection_name": "-leading-dash"},
        {"vector_size": 0},
        {"vector_size": -768},
        {"vector_size": True},
        {"distance": "manhattan"},
        {"storage_path": ""},
        {"storage_path": "bad\x00path"},
        {"storage_path": 123},
    ],
)
def test_vector_store_config_rejects_invalid_values(kwargs):
    with pytest.raises(ValueError):
        VectorStoreConfig(**kwargs)


def test_initialize_collection_creates_and_validates_schema():
    client = _FakeQdrantClient()
    store = QdrantVectorStore(
        config=VectorStoreConfig(collection_name="biomed_test", vector_size=4, distance="cosine"),
        client=client,
    )

    info = store.initialize_collection()
    assert info.name == "biomed_test"
    assert info.vector_size == 4
    assert info.distance == "cosine"
    assert info.points_count == 0
    assert info.status == "green"
    assert len(client.created_calls) == 1

    # Re-initializing an existing matching collection is idempotent.
    second_info = store.initialize_collection()
    assert second_info == info
    assert len(client.created_calls) == 1

    # Dimension mismatch on existing collection fails explicitly.
    wrong_dim_store = QdrantVectorStore(
        config=VectorStoreConfig(collection_name="biomed_test", vector_size=768, distance="cosine"),
        client=client,
    )
    with pytest.raises(VectorStoreError) as dim_err:
        wrong_dim_store.initialize_collection()
    assert dim_err.value.code == "dimension_mismatch"

    # Distance mismatch on existing collection fails explicitly.
    wrong_dist_store = QdrantVectorStore(
        config=VectorStoreConfig(collection_name="biomed_test", vector_size=4, distance="dot"),
        client=client,
    )
    with pytest.raises(VectorStoreError) as dist_err:
        wrong_dist_store.initialize_collection()
    assert dist_err.value.code == "distance_mismatch"


def test_local_persistent_client_is_created_lazily(monkeypatch, tmp_path):
    created_paths = []

    class FakeLocalClient(_FakeQdrantClient):
        def __init__(self, path):
            super().__init__()
            created_paths.append(path)

    import qdrant_client

    monkeypatch.setattr(qdrant_client, "QdrantClient", FakeLocalClient)

    storage_dir = tmp_path / "qdrant_store"
    store = QdrantVectorStore(
        config=VectorStoreConfig(
            collection_name="lazy_col",
            vector_size=4,
            storage_path=storage_dir,
        )
    )
    # Constructing store does not open storage yet.
    assert created_paths == []

    with store:
        store.initialize_collection()
        assert created_paths == [str(storage_dir)]
    assert store._client is None


def test_upsert_stores_uuid_and_complete_payload_metadata():
    client = _FakeQdrantClient()
    store = QdrantVectorStore(
        config=VectorStoreConfig(collection_name="biomed_test", vector_size=4),
        client=client,
    )
    store.initialize_collection()

    source_meta = {"corpus": "guidelines", "tags": ["diabetes"]}
    item = _make_embedded_chunk(
        chunk_id="mb-123456",
        document_name="diabetes.pdf",
        page_number=3,
        text="HbA1c >= 6.5% indicates glycemic elevation.",
        source="who",
        vector=(0.8, 0.6, 0.0, 0.0),
        model_name="pritamdeka/S-PubMedBert-MS-MARCO",
        source_metadata=source_meta,
    )

    assert store.upsert_chunks([]) == 0
    assert store.upsert_chunks([item]) == 1

    # Mutating caller's nested metadata after upsert must not alter stored payload.
    source_meta["tags"].append("mutated")

    stored_points = list(client.collections["biomed_test"]["points"].values())
    assert len(stored_points) == 1
    point = stored_points[0]

    # Point ID must be a valid UUID string (deterministic across re-upserts).
    assert str(uuid.UUID(point.id)) == point.id
    assert point.payload["chunk_id"] == "mb-123456"
    assert point.payload["document_name"] == "diabetes.pdf"
    assert point.payload["page_number"] == 3
    assert point.payload["text"] == "HbA1c >= 6.5% indicates glycemic elevation."
    assert point.payload["source"] == "who"
    assert point.payload["embedding_model"] == "pritamdeka/S-PubMedBert-MS-MARCO"
    assert point.payload["source_metadata"] == {
        "corpus": "guidelines",
        "tags": ["diabetes"],
    }

    # Re-upserting the same chunk updates in place rather than duplicating.
    assert store.upsert_chunks([item]) == 1
    assert store.get_collection_info().points_count == 1


def test_semantic_search_and_metadata_filtering():
    client = _FakeQdrantClient()
    store = QdrantVectorStore(
        config=VectorStoreConfig(collection_name="biomed_test", vector_size=4),
        client=client,
    )
    store.initialize_collection()

    items = [
        _make_embedded_chunk(
            chunk_id="mb-1",
            document_name="cardio.pdf",
            page_number=1,
            text="Beta-blocker therapy reduces heart rate.",
            source="pubmed",
            vector=(1.0, 0.0, 0.0, 0.0),
            source_metadata={"specialty": "cardiology", "year": 2024},
        ),
        _make_embedded_chunk(
            chunk_id="mb-2",
            document_name="endo.pdf",
            page_number=2,
            text="Metformin manages insulin resistance.",
            source="who",
            vector=(0.9, 0.1, 0.0, 0.0),
            source_metadata={"specialty": "endocrinology", "year": 2025},
        ),
        _make_embedded_chunk(
            chunk_id="mb-3",
            document_name="pulm.pdf",
            page_number=4,
            text="Spirometry assesses airway obstruction.",
            source="pubmed",
            vector=(0.0, 0.0, 1.0, 0.0),
            source_metadata={"specialty": "pulmonology", "year": 2023},
        ),
    ]
    store.upsert_chunks(items)

    # Unfiltered search returns ranked structured results.
    results = store.search((1.0, 0.0, 0.0, 0.0), limit=2)
    assert len(results) == 2
    assert results[0].chunk_id == "mb-1"
    assert math.isclose(results[0].score, 1.0, rel_tol=1e-5)
    assert results[0].document_name == "cardio.pdf"
    assert results[0].page_number == 1
    assert results[0].embedding_model == "pritamdeka/S-PubMedBert-MS-MARCO"
    assert results[1].chunk_id == "mb-2"

    # Mutating serialized search result must not alter stored metadata.
    as_dict = results[0].to_dict()
    as_dict["source_metadata"]["specialty"] = "mutated"
    assert results[0].source_metadata["specialty"] == "cardiology"

    # Filter by nested metadata field and MatchAny list.
    filtered = store.search(
        (1.0, 0.0, 0.0, 0.0),
        limit=5,
        filters={"source_metadata.specialty": ["endocrinology", "pulmonology"]},
    )
    assert [r.chunk_id for r in filtered] == ["mb-2", "mb-3"]

    # Score threshold excludes low-similarity hit.
    thresholded = store.search(
        (1.0, 0.0, 0.0, 0.0),
        limit=5,
        score_threshold=0.95,
    )
    assert [r.chunk_id for r in thresholded] == ["mb-1", "mb-2"]


def test_delete_by_document_removes_matching_vectors():
    client = _FakeQdrantClient()
    store = QdrantVectorStore(
        config=VectorStoreConfig(collection_name="biomed_test", vector_size=4),
        client=client,
    )
    store.initialize_collection()

    store.upsert_chunks(
        [
            _make_embedded_chunk(chunk_id="mb-1", document_name="doc_a.pdf", source="who"),
            _make_embedded_chunk(chunk_id="mb-2", document_name="doc_a.pdf", source="pubmed"),
            _make_embedded_chunk(chunk_id="mb-3", document_name="doc_b.pdf", source="who"),
        ]
    )

    # Scoped delete by document + source.
    store.delete_by_document("doc_a.pdf", source="who")
    assert store.get_collection_info().points_count == 2

    # Full delete by document name.
    store.delete_by_document("doc_a.pdf")
    remaining = store.search((1.0, 0.0, 0.0, 0.0), limit=5)
    assert [r.chunk_id for r in remaining] == ["mb-3"]


def test_validates_missing_collection_dimensions_inputs_and_filters():
    client = _FakeQdrantClient()
    store = QdrantVectorStore(
        config=VectorStoreConfig(collection_name="missing_col", vector_size=4),
        client=client,
    )

    with pytest.raises(VectorStoreError) as info_err:
        store.get_collection_info()
    assert info_err.value.code == "collection_not_found"

    with pytest.raises(VectorStoreError) as upsert_missing:
        store.upsert_chunks([_make_embedded_chunk(vector=(1.0, 0.0, 0.0, 0.0))])
    assert upsert_missing.value.code == "collection_not_found"

    with pytest.raises(VectorStoreError) as search_missing:
        store.search((1.0, 0.0, 0.0, 0.0))
    assert search_missing.value.code == "collection_not_found"

    with pytest.raises(VectorStoreError) as delete_missing:
        store.delete_by_document("doc.pdf")
    assert delete_missing.value.code == "collection_not_found"

    store.initialize_collection()

    with pytest.raises(VectorStoreError) as bad_seq:
        store.upsert_chunks("not-a-sequence")  # type: ignore[arg-type]
    assert bad_seq.value.code == "invalid_input"

    with pytest.raises(VectorStoreError) as bad_item:
        store.upsert_chunks(["not-an-embedded-chunk"])  # type: ignore[list-item]
    assert bad_item.value.code == "invalid_chunk"

    with pytest.raises(VectorStoreError) as bad_dim:
        store.upsert_chunks([_make_embedded_chunk(vector=(1.0, 0.0))])
    assert bad_dim.value.code == "dimension_mismatch"

    with pytest.raises(VectorStoreError) as nan_vec:
        store.upsert_chunks([_make_embedded_chunk(vector=(1.0, float("nan"), 0.0, 0.0))])
    assert nan_vec.value.code == "invalid_vector"

    with pytest.raises(VectorStoreError) as bad_query_dim:
        store.search((1.0, 0.0))
    assert bad_query_dim.value.code == "dimension_mismatch"

    with pytest.raises(VectorStoreError) as bad_limit:
        store.search((1.0, 0.0, 0.0, 0.0), limit=0)
    assert bad_limit.value.code == "invalid_limit"

    with pytest.raises(VectorStoreError) as bad_threshold:
        store.search((1.0, 0.0, 0.0, 0.0), score_threshold=float("inf"))
    assert bad_threshold.value.code == "invalid_input"

    with pytest.raises(VectorStoreError) as bad_delete_name:
        store.delete_by_document("   ")
    assert bad_delete_name.value.code == "invalid_input"

    with pytest.raises(VectorStoreError) as bad_delete_source:
        store.delete_by_document("doc.pdf", source=" ")
    assert bad_delete_source.value.code == "invalid_input"


@pytest.mark.parametrize(
    "bad_filter",
    [
        "not-a-dict",
        {"": "value"},
        {"bad key!": "value"},
        {"document_name": "   "},
        {"page_number": []},
        {"page_number": [True, False]},
        {"source": {"nested": "dict"}},
        {"score": float("nan")},
        {"document_name": None},
    ],
)
def test_rejects_invalid_filters(bad_filter):
    client = _FakeQdrantClient()
    store = QdrantVectorStore(
        config=VectorStoreConfig(collection_name="biomed_test", vector_size=4),
        client=client,
    )
    store.initialize_collection()

    with pytest.raises(VectorStoreError) as err:
        store.search((1.0, 0.0, 0.0, 0.0), filters=bad_filter)  # type: ignore[arg-type]
    assert err.value.code == "invalid_filter"


def test_qdrant_errors_are_sanitized():
    client = _FakeQdrantClient()
    store = QdrantVectorStore(
        config=VectorStoreConfig(collection_name="biomed_test", vector_size=4),
        client=client,
    )
    store.initialize_collection()

    for op, action in [
        ("upsert", lambda: store.upsert_chunks([_make_embedded_chunk()])),
        ("query_points", lambda: store.search((1.0, 0.0, 0.0, 0.0))),
        ("delete", lambda: store.delete_by_document("doc.pdf")),
        ("get_collection", lambda: store.get_collection_info()),
    ]:
        client.fail_on = op
        with pytest.raises(VectorStoreError) as err:
            action()
        assert err.value.code == "qdrant_error"
        assert "SENSITIVE_QDRANT_SECRET" not in str(err.value)
        assert "PATIENT_TEXT" not in str(err.value)
        client.fail_on = None
