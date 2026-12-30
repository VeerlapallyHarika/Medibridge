"""Integration tests covering ingestion -> embeddings -> real local Qdrant storage.

Uses the actual installed ``qdrant-client`` against a temporary local persistent
directory (``tmp_path``) with synthetic biomedical PDFs and a deterministic mocked
embedding model. No external network calls, model downloads, or live Qdrant
server are required, and no real patient data is used.
"""

import math
import shutil
from types import SimpleNamespace

import pymupdf
import pytest
import torch

from ai_service.embeddings import BiomedicalEmbedder, EmbeddingConfig
from ai_service.ingestion import IngestionConfig, ingest_pdf_bytes
from ai_service.vector_store import (
    QdrantVectorStore,
    VectorStoreConfig,
    VectorStoreError,
)


def _make_synthetic_pdf_bytes(pages: list[str], *, title: str) -> bytes:
    """Create a synthetic in-memory biomedical PDF."""
    doc = pymupdf.open()
    try:
        doc.set_metadata({"title": title, "author": "MediBridge Synthetic Test"})
        for page_text in pages:
            page = doc.new_page()
            page.insert_textbox(
                pymupdf.Rect(50, 50, 550, 750),
                page_text,
                fontsize=11,
            )
        return doc.tobytes()
    finally:
        doc.close()


class _DeterministicTokenizer:
    """Minimal tokenizer mock that preserves raw texts for deterministic vectors."""

    def __call__(self, texts, **kwargs):
        batch_size = len(texts)
        return {
            "input_ids": torch.ones((batch_size, 2), dtype=torch.long),
            "attention_mask": torch.ones((batch_size, 2), dtype=torch.long),
            "raw_texts": list(texts),
        }


class _DeterministicTopicModel:
    """Produces deterministic 4-dim topic vectors without downloading weights.

    Axis 0: cardiology (beta-blocker / hypertension / heart)
    Axis 1: endocrinology (metformin / diabetes / hba1c)
    Axis 2: pulmonology (spirometry / airway / dyspnea)
    Axis 3: general / fallback
    """

    def to(self, device: str):
        return self

    def eval(self):
        return self

    def __call__(self, input_ids, attention_mask=None, raw_texts=None, **kwargs):
        batch_size, seq_len = input_ids.shape
        hidden = torch.zeros((batch_size, seq_len, 4), dtype=torch.float32)

        for idx, text in enumerate(raw_texts or []):
            lowered = text.lower()
            vec = [0.0, 0.0, 0.0, 0.0]
            if any(term in lowered for term in ("beta-blocker", "hypertension", "heart")):
                vec[0] = 1.0
            if any(term in lowered for term in ("metformin", "diabetes", "hba1c")):
                vec[1] = 1.0
            if any(term in lowered for term in ("spirometry", "airway", "dyspnea")):
                vec[2] = 1.0
            if vec == [0.0, 0.0, 0.0, 0.0]:
                vec[3] = 1.0
            hidden[idx, :, :] = torch.tensor(vec, dtype=torch.float32)

        return SimpleNamespace(last_hidden_state=hidden)


def _build_deterministic_embedder() -> BiomedicalEmbedder:
    return BiomedicalEmbedder(
        config=EmbeddingConfig(
            model_name="synthetic/deterministic-biomed-test",
            batch_size=2,
            device="cpu",
            pooling="mean",
            normalize=True,
            expected_dimension=4,
        ),
        tokenizer=_DeterministicTokenizer(),
        model=_DeterministicTopicModel(),
    )


def test_ingestion_embedding_and_qdrant_end_to_end_persistence(tmp_path):
    storage_dir = tmp_path / "qdrant_integration_store"
    collection_name = "medibridge_integration_test"

    # Synthetic biomedical PDFs (no real patient data).
    cardio_pdf = _make_synthetic_pdf_bytes(
        [
            "Hypertension review: beta-blocker therapy helps regulate heart rate.",
        ],
        title="Synthetic Cardiology Summary",
    )
    endo_pdf = _make_synthetic_pdf_bytes(
        [
            "Glycemic control: HbA1c >= 6.5% warrants evaluation. Metformin is common first-line therapy for type 2 diabetes.",
            "Follow-up airway screen: spirometry measures airflow limitation and dyspnea etiology.",
        ],
        title="Synthetic Endocrine and Pulmonary Summary",
    )

    ing_config = IngestionConfig(chunk_size=500, chunk_overlap=50)
    cardio_doc = ingest_pdf_bytes(
        cardio_pdf,
        document_name="cardio_guide.pdf",
        source="synthetic_pubmed",
        source_metadata={"specialty": "cardiology", "tags": ["heart", "bp"]},
        config=ing_config,
    )
    endo_doc = ingest_pdf_bytes(
        endo_pdf,
        document_name="endo_pulm_guide.pdf",
        source="synthetic_who",
        source_metadata={"specialty": "internal_medicine", "year": 2025},
        config=ing_config,
    )

    assert cardio_doc.status == "ok"
    assert endo_doc.status == "ok"

    embedder = _build_deterministic_embedder()
    cardio_embedded = embedder.embed_chunks(cardio_doc.chunks)
    endo_embedded = embedder.embed_chunks(endo_doc.chunks)

    all_embedded = cardio_embedded + endo_embedded
    assert len(all_embedded) == 3

    store_config = VectorStoreConfig(
        collection_name=collection_name,
        vector_size=4,
        distance="cosine",
        storage_path=storage_dir,
    )

    try:
        # Phase 1: Create collection, insert EmbeddedChunk objects, verify search & filters.
        with QdrantVectorStore(config=store_config) as store:
            info = store.initialize_collection()
            assert info.name == collection_name
            assert info.vector_size == 4
            assert info.distance == "cosine"
            assert info.points_count == 0
            assert info.status == "green"

            inserted = store.upsert_chunks(all_embedded)
            assert inserted == 3
            assert store.get_collection_info().points_count == 3

            # Idempotent re-upsert updates in place without duplicating points.
            assert store.upsert_chunks([cardio_embedded[0]]) == 1
            assert store.get_collection_info().points_count == 3

            # Semantic vector search for endocrinology topic (axis 1).
            endo_query = (0.0, 1.0, 0.0, 0.0)
            results = store.search(endo_query, limit=3)
            assert len(results) == 3
            assert results[0].chunk_id == endo_embedded[0].chunk_id
            assert math.isclose(results[0].score, 1.0, rel_tol=1e-5)
            assert results[0].document_name == "endo_pulm_guide.pdf"
            assert results[0].page_number == 1
            assert results[0].source == "synthetic_who"
            assert results[0].embedding_model == "synthetic/deterministic-biomed-test"
            assert "Metformin" in results[0].text
            assert "HbA1c >= 6.5%" in results[0].text
            assert results[0].source_metadata == {
                "specialty": "internal_medicine",
                "year": 2025,
            }

            # Metadata filtering: top-level field.
            filtered_doc = store.search(
                (1.0, 0.0, 0.0, 0.0),
                limit=5,
                filters={"document_name": "endo_pulm_guide.pdf"},
            )
            assert len(filtered_doc) == 2
            assert all(r.document_name == "endo_pulm_guide.pdf" for r in filtered_doc)

            # Metadata filtering: nested dotted metadata key.
            filtered_nested = store.search(
                (0.0, 0.0, 1.0, 0.0),
                limit=5,
                filters={"source_metadata.specialty": "cardiology"},
            )
            assert len(filtered_nested) == 1
            assert filtered_nested[0].chunk_id == cardio_embedded[0].chunk_id
            assert filtered_nested[0].source_metadata["tags"] == ["heart", "bp"]

            # Metadata filtering: MatchAny list + score threshold.
            filtered_any = store.search(
                (0.0, 0.0, 1.0, 0.0),
                limit=5,
                filters={"source_metadata.specialty": ["cardiology", "internal_medicine"]},
                score_threshold=0.9,
            )
            assert len(filtered_any) == 1
            assert filtered_any[0].chunk_id == endo_embedded[1].chunk_id
            assert filtered_any[0].page_number == 2

        # Phase 2: Reopen a fresh store on the same directory to verify disk persistence.
        assert storage_dir.exists()
        with QdrantVectorStore(config=store_config) as reopened:
            reopened_info = reopened.get_collection_info()
            assert reopened_info.points_count == 3
            assert reopened_info.vector_size == 4
            assert reopened_info.distance == "cosine"

            persisted_hits = reopened.search((1.0, 0.0, 0.0, 0.0), limit=1)
            assert len(persisted_hits) == 1
            assert persisted_hits[0].chunk_id == cardio_embedded[0].chunk_id
            assert math.isclose(persisted_hits[0].score, 1.0, rel_tol=1e-5)

            # Validate wrong dimension / wrong distance against persisted collection.
            wrong_dim_cfg = VectorStoreConfig(
                collection_name=collection_name,
                vector_size=768,
                distance="cosine",
                storage_path=storage_dir,
            )
            # Reuse the open local client so we do not hit the single-process lock.
            wrong_dim_store = QdrantVectorStore(
                config=wrong_dim_cfg,
                client=reopened._client,
            )
            with pytest.raises(VectorStoreError) as dim_err:
                wrong_dim_store.initialize_collection()
            assert dim_err.value.code == "dimension_mismatch"

            wrong_dist_cfg = VectorStoreConfig(
                collection_name=collection_name,
                vector_size=4,
                distance="dot",
                storage_path=storage_dir,
            )
            wrong_dist_store = QdrantVectorStore(
                config=wrong_dist_cfg,
                client=reopened._client,
            )
            with pytest.raises(VectorStoreError) as dist_err:
                wrong_dist_store.initialize_collection()
            assert dist_err.value.code == "distance_mismatch"

            # Delete one document and verify remaining count.
            reopened.delete_by_document("endo_pulm_guide.pdf")
            assert reopened.get_collection_info().points_count == 1

        # Phase 3: Reopen again to confirm deletion persisted on disk.
        with QdrantVectorStore(config=store_config) as after_delete:
            assert after_delete.get_collection_info().points_count == 1
            remaining = after_delete.search((1.0, 0.0, 0.0, 0.0), limit=5)
            assert [r.chunk_id for r in remaining] == [cardio_embedded[0].chunk_id]

            # Wrong query vector dimension rejected cleanly.
            with pytest.raises(VectorStoreError) as bad_query_err:
                after_delete.search((1.0, 0.0))
            assert bad_query_err.value.code == "dimension_mismatch"
    finally:
        # Explicitly verify temporary local Qdrant files release locks and clean up.
        if storage_dir.exists():
            shutil.rmtree(storage_dir)
        assert not storage_dir.exists()


def test_scoped_delete_by_document_and_source_on_real_qdrant(tmp_path):
    storage_dir = tmp_path / "qdrant_scoped_delete"
    embedder = _build_deterministic_embedder()

    doc_a_who = ingest_pdf_bytes(
        _make_synthetic_pdf_bytes(
            ["Beta-blocker guideline from WHO."],
            title="Shared Name WHO",
        ),
        document_name="shared_guideline.pdf",
        source="who",
    )
    doc_a_pubmed = ingest_pdf_bytes(
        _make_synthetic_pdf_bytes(
            ["Beta-blocker study from PubMed."],
            title="Shared Name PubMed",
        ),
        document_name="shared_guideline.pdf",
        source="pubmed",
    )

    embedded_who = embedder.embed_chunks(doc_a_who.chunks)
    embedded_pubmed = embedder.embed_chunks(doc_a_pubmed.chunks)

    config = VectorStoreConfig(
        collection_name="scoped_delete_test",
        vector_size=4,
        distance="cosine",
        storage_path=storage_dir,
    )

    try:
        with QdrantVectorStore(config=config) as store:
            store.initialize_collection()
            store.upsert_chunks(embedded_who + embedded_pubmed)
            assert store.get_collection_info().points_count == 2

            # Delete only the 'who' source entry; 'pubmed' entry must remain.
            store.delete_by_document("shared_guideline.pdf", source="who")
            assert store.get_collection_info().points_count == 1
            remaining = store.search((1.0, 0.0, 0.0, 0.0), limit=5)
            assert len(remaining) == 1
            assert remaining[0].source == "pubmed"
            assert remaining[0].chunk_id == embedded_pubmed[0].chunk_id
    finally:
        if storage_dir.exists():
            shutil.rmtree(storage_dir)
        assert not storage_dir.exists()
