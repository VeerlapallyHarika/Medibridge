import math
import sys
from types import SimpleNamespace

import pymupdf
import pytest
import torch

from ai_service import embeddings
from ai_service.embeddings import (
    DEFAULT_EMBEDDING_MODEL,
    BiomedicalEmbedder,
    EmbeddingConfig,
    EmbeddingError,
    get_embedding_config,
)
from ai_service.ingestion import DocumentChunk, ingest_pdf_bytes


def _make_chunk(
    text: str,
    *,
    chunk_id: str = "mb-0001",
    page_number: int = 1,
    chunk_index: int = 0,
    metadata: dict | None = None,
) -> DocumentChunk:
    return DocumentChunk(
        chunk_id=chunk_id,
        text=text,
        document_name="guideline.pdf",
        page_number=page_number,
        chunk_index=chunk_index,
        page_chunk_index=0,
        source="pubmed_sample",
        total_pages=2,
        char_count=len(text),
        metadata=metadata
        if metadata is not None
        else {
            "document_name": "guideline.pdf",
            "page_number": page_number,
            "source": "pubmed_sample",
            "source_metadata": {"tags": ["cardiology"]},
        },
    )


class _FakeTokenizer:
    def __init__(self, *, seq_len: int = 4, fail: bool = False):
        self.seq_len = seq_len
        self.fail = fail
        self.calls: list[list[str]] = []
        self.kwargs: list[dict] = []

    def __call__(self, texts, **kwargs):
        if self.fail:
            raise RuntimeError("sensitive tokenizer failure details")
        self.calls.append(list(texts))
        self.kwargs.append(dict(kwargs))
        batch_size = len(texts)
        input_ids = torch.ones((batch_size, self.seq_len), dtype=torch.long)
        # First 2 tokens active, remaining tokens padding.
        attention_mask = torch.zeros((batch_size, self.seq_len), dtype=torch.long)
        attention_mask[:, :2] = 1
        return {"input_ids": input_ids, "attention_mask": attention_mask}


class _FakeModel:
    def __init__(
        self,
        *,
        hidden_dim: int = 4,
        output_mode: str = "object",
        fail: bool = False,
        produce_nan: bool = False,
        produce_zero: bool = False,
    ):
        self.hidden_dim = hidden_dim
        self.output_mode = output_mode
        self.fail = fail
        self.produce_nan = produce_nan
        self.produce_zero = produce_zero
        self.moved_to: list[str] = []
        self.eval_called = False
        self.training_flags: list[bool] = []
        self.call_sizes: list[int] = []

    def to(self, device: str):
        self.moved_to.append(device)
        return self

    def eval(self):
        self.eval_called = True
        return self

    def __call__(self, input_ids, attention_mask=None, **kwargs):
        if self.fail:
            raise RuntimeError("sensitive forward pass failure")
        batch_size, seq_len = input_ids.shape
        self.call_sizes.append(batch_size)
        self.training_flags.append(torch.is_grad_enabled())

        if self.produce_zero:
            hidden = torch.zeros((batch_size, seq_len, self.hidden_dim), dtype=torch.float32)
        else:
            hidden = torch.zeros((batch_size, seq_len, self.hidden_dim), dtype=torch.float32)
            # Token 0 (CLS): [1, 0, 0, ...]
            hidden[:, 0, 0] = 1.0
            # Token 1 (active): [3, 4, 0, ...]
            hidden[:, 1, 0] = 3.0
            if self.hidden_dim > 1:
                hidden[:, 1, 1] = 4.0
            # Tokens 2+ (padding): huge values that mean pooling MUST ignore.
            if seq_len > 2:
                hidden[:, 2:, :] = 100.0

        if self.produce_nan:
            hidden[0, 0, 0] = float("nan")

        if self.output_mode == "tuple":
            return (hidden,)
        return SimpleNamespace(last_hidden_state=hidden)


def test_importing_module_does_not_load_model():
    embedder = BiomedicalEmbedder()
    assert embedder.is_loaded is False
    assert embedder.device is None


def test_get_embedding_config_uses_env_var_and_default(monkeypatch):
    monkeypatch.delenv("BIOBERT_MODEL_NAME", raising=False)
    default_cfg = get_embedding_config()
    assert default_cfg.model_name == DEFAULT_EMBEDDING_MODEL
    assert default_cfg.pooling == "mean"
    assert default_cfg.normalize is True

    monkeypatch.setenv("BIOBERT_MODEL_NAME", "custom/biomed-embedder")
    custom_cfg = get_embedding_config()
    assert custom_cfg.model_name == "custom/biomed-embedder"


@pytest.mark.parametrize(
    "kwargs",
    [
        {"model_name": ""},
        {"model_name": "   "},
        {"batch_size": 0},
        {"batch_size": -4},
        {"batch_size": True},
        {"max_length": 0},
        {"max_length": False},
        {"device": ""},
        {"device": "tpu"},
        {"device": "mps"},
        {"pooling": "max"},
        {"normalize": "yes"},
        {"local_files_only": 1},
        {"expected_dimension": 0},
        {"expected_dimension": False},
    ],
)
def test_embedding_config_rejects_invalid_values(kwargs):
    with pytest.raises(ValueError):
        EmbeddingConfig(**kwargs)


def test_mean_pooling_ignores_padding_and_normalizes():
    tokenizer = _FakeTokenizer(seq_len=4)
    model = _FakeModel(hidden_dim=4)
    config = EmbeddingConfig(
        batch_size=2,
        device="cpu",
        pooling="mean",
        normalize=True,
        expected_dimension=4,
    )
    embedder = BiomedicalEmbedder(config=config, tokenizer=tokenizer, model=model)

    chunk = _make_chunk("HbA1c >= 6.5% supports diabetes evaluation.")
    results = embedder.embed_chunks([chunk])

    assert len(results) == 1
    assert model.eval_called is True
    assert model.moved_to == ["cpu"]
    assert model.training_flags == [False]

    # Active tokens: [1, 0, 0, 0] and [3, 4, 0, 0] -> mean [2, 2, 0, 0]
    # L2 norm = sqrt(8) -> [1/sqrt(2), 1/sqrt(2), 0, 0]
    vec = results[0].embedding
    assert results[0].dimension == 4
    assert len(vec) == 4
    assert math.isclose(vec[0], 1.0 / math.sqrt(2.0), rel_tol=1e-5)
    assert math.isclose(vec[1], 1.0 / math.sqrt(2.0), rel_tol=1e-5)
    assert vec[2] == 0.0
    assert vec[3] == 0.0
    norm = math.sqrt(sum(v * v for v in vec))
    assert math.isclose(norm, 1.0, rel_tol=1e-5)


def test_unnormalized_mean_pooling_and_cls_pooling_with_tuple_output():
    tokenizer = _FakeTokenizer(seq_len=4)
    mean_model = _FakeModel(hidden_dim=4, output_mode="tuple")
    mean_embedder = BiomedicalEmbedder(
        config=EmbeddingConfig(device="cpu", pooling="mean", normalize=False),
        tokenizer=tokenizer,
        model=mean_model,
    )
    mean_vec = mean_embedder.embed_texts(["Beta-blocker dosage review."])[0]
    assert math.isclose(mean_vec[0], 2.0, rel_tol=1e-5)
    assert math.isclose(mean_vec[1], 2.0, rel_tol=1e-5)
    assert mean_vec[2] == 0.0

    cls_model = _FakeModel(hidden_dim=4, output_mode="object")
    cls_embedder = BiomedicalEmbedder(
        config=EmbeddingConfig(device="cpu", pooling="cls", normalize=False),
        tokenizer=tokenizer,
        model=cls_model,
    )
    cls_vec = cls_embedder.embed_texts(["Beta-blocker dosage review."])[0]
    assert cls_vec == (1.0, 0.0, 0.0, 0.0)


def test_zero_vector_normalization_is_finite():
    tokenizer = _FakeTokenizer(seq_len=3)
    model = _FakeModel(hidden_dim=4, produce_zero=True)
    embedder = BiomedicalEmbedder(
        config=EmbeddingConfig(device="cpu", normalize=True),
        tokenizer=tokenizer,
        model=model,
    )

    vec = embedder.embed_texts(["Zero hidden state regression test."])[0]
    assert vec == (0.0, 0.0, 0.0, 0.0)
    assert all(math.isfinite(v) for v in vec)


def test_batch_embedding_slices_requests_and_preserves_metadata_isolation():
    tokenizer = _FakeTokenizer(seq_len=4)
    model = _FakeModel(hidden_dim=4)
    embedder = BiomedicalEmbedder(
        config=EmbeddingConfig(batch_size=2, device="cpu", max_length=256),
        tokenizer=tokenizer,
        model=model,
    )

    source_meta = {"nested": {"tags": ["diabetes"]}}
    chunks = [
        _make_chunk(f"Clinical note {i}.", chunk_id=f"mb-{i}", chunk_index=i, metadata=source_meta)
        for i in range(5)
    ]

    embedded = embedder.embed_chunks(chunks)

    assert len(embedded) == 5
    assert model.call_sizes == [2, 2, 1]
    assert len(tokenizer.calls) == 3
    assert all(kw["max_length"] == 256 and kw["truncation"] is True and kw["padding"] is True for kw in tokenizer.kwargs)
    assert [item.chunk_id for item in embedded] == [f"mb-{i}" for i in range(5)]

    # Mutating original chunk metadata or serialized output must not alter stored metadata.
    source_meta["nested"]["tags"].append("mutated")
    assert embedded[0].metadata["nested"]["tags"] == ["diabetes"]

    as_dict = embedded[0].to_dict()
    as_dict["metadata"]["nested"]["tags"].append("dict-mutated")
    assert embedded[0].metadata["nested"]["tags"] == ["diabetes"]
    assert as_dict["dimension"] == 4
    assert as_dict["model_name"] == DEFAULT_EMBEDDING_MODEL
    assert as_dict["pooling"] == "mean"
    assert as_dict["normalized"] is True
    assert len(as_dict["embedding"]) == 4


def test_model_loading_is_reused_across_requests(monkeypatch):
    load_counts = {"tokenizer": 0, "model": 0}
    fake_tokenizer = _FakeTokenizer(seq_len=4)
    fake_model = _FakeModel(hidden_dim=4)

    class FakeAutoTokenizer:
        @staticmethod
        def from_pretrained(model_name, **kwargs):
            load_counts["tokenizer"] += 1
            return fake_tokenizer

    class FakeAutoModel:
        @staticmethod
        def from_pretrained(model_name, **kwargs):
            load_counts["model"] += 1
            return fake_model

    fake_transformers = SimpleNamespace(
        AutoTokenizer=FakeAutoTokenizer,
        AutoModel=FakeAutoModel,
    )
    monkeypatch.setitem(sys.modules, "transformers", fake_transformers)
    monkeypatch.setattr(torch.cuda, "is_available", lambda: False)

    embedder = BiomedicalEmbedder(config=EmbeddingConfig(device="auto", batch_size=2))
    assert embedder.is_loaded is False

    embedder.embed_chunks([_make_chunk("First request.")])
    embedder.embed_chunks([_make_chunk("Second request.")])

    assert embedder.is_loaded is True
    assert embedder.device == "cpu"
    assert load_counts == {"tokenizer": 1, "model": 1}


def test_device_selection_supports_gpu_and_rejects_unavailable_cuda(monkeypatch):
    class _RecordingTensor:
        def __init__(self, tensor):
            self._tensor = tensor
            self.moved_to: list[str] = []

        def to(self, device: str):
            self.moved_to.append(device)
            return self._tensor

    moved_inputs: list[tuple[str, list[str]]] = []

    class _RecordingTokenizer(_FakeTokenizer):
        def __call__(self, texts, **kwargs):
            encoded = super().__call__(texts, **kwargs)
            wrapped = {k: _RecordingTensor(v) for k, v in encoded.items()}
            for k, t in wrapped.items():
                moved_inputs.append((k, t.moved_to))
            return wrapped

    tokenizer = _RecordingTokenizer(seq_len=4)
    model = _FakeModel(hidden_dim=4)

    monkeypatch.setattr(torch.cuda, "is_available", lambda: True)
    monkeypatch.setattr(torch.cuda, "device_count", lambda: 1)

    auto_embedder = BiomedicalEmbedder(
        config=EmbeddingConfig(device="auto"),
        tokenizer=tokenizer,
        model=model,
    )
    auto_embedder.embed_texts(["GPU selection check."])
    assert auto_embedder.device == "cuda"
    assert model.moved_to[-1] == "cuda"
    assert all(devices == ["cuda"] for _, devices in moved_inputs)

    # Out-of-range CUDA index should fail cleanly.
    bad_idx_embedder = BiomedicalEmbedder(
        config=EmbeddingConfig(device="cuda:2"),
        tokenizer=tokenizer,
        model=model,
    )
    with pytest.raises(EmbeddingError) as idx_err:
        bad_idx_embedder.embed_texts(["Invalid GPU index."])
    assert idx_err.value.code == "device_unavailable"

    # Explicitly requesting CUDA when unavailable should fail cleanly.
    monkeypatch.setattr(torch.cuda, "is_available", lambda: False)
    cpu_only_embedder = BiomedicalEmbedder(
        config=EmbeddingConfig(device="cuda"),
        tokenizer=tokenizer,
        model=model,
    )
    with pytest.raises(EmbeddingError) as cuda_err:
        cpu_only_embedder.embed_texts(["Unavailable GPU."])
    assert cuda_err.value.code == "device_unavailable"


def test_empty_input_returns_empty_without_loading_model():
    embedder = BiomedicalEmbedder()
    assert embedder.embed_chunks([]) == []
    assert embedder.embed_texts([]) == []
    assert embedder.is_loaded is False


def test_invalid_inputs_and_empty_text_raise_embedding_error():
    embedder = BiomedicalEmbedder(
        config=EmbeddingConfig(device="cpu"),
        tokenizer=_FakeTokenizer(),
        model=_FakeModel(),
    )

    with pytest.raises(EmbeddingError) as not_seq_chunks:
        embedder.embed_chunks("not a sequence")  # type: ignore[arg-type]
    assert not_seq_chunks.value.code == "invalid_input"

    with pytest.raises(EmbeddingError) as bad_chunk:
        embedder.embed_chunks(["not a DocumentChunk"])  # type: ignore[list-item]
    assert bad_chunk.value.code == "invalid_chunk"

    with pytest.raises(EmbeddingError) as empty_chunk_text:
        embedder.embed_chunks([_make_chunk("   \n\t  ")])
    assert empty_chunk_text.value.code == "empty_text"

    with pytest.raises(EmbeddingError) as not_seq_texts:
        embedder.embed_texts("plain string")  # type: ignore[arg-type]
    assert not_seq_texts.value.code == "invalid_input"

    with pytest.raises(EmbeddingError) as bad_text_item:
        embedder.embed_texts([123])  # type: ignore[list-item]
    assert bad_text_item.value.code == "invalid_input"

    with pytest.raises(EmbeddingError) as empty_text_item:
        embedder.embed_texts(["valid", "   "])
    assert empty_text_item.value.code == "empty_text"

    with pytest.raises(EmbeddingError) as bad_batch_size:
        embedder.embed_chunks([_make_chunk("Valid text.")], batch_size=0)
    assert bad_batch_size.value.code == "invalid_batch_size"

    with pytest.raises(EmbeddingError) as half_injection:
        BiomedicalEmbedder(tokenizer=_FakeTokenizer())
    assert half_injection.value.code == "invalid_configuration"


def test_handles_model_load_and_inference_failures_safely(monkeypatch):
    class FailingAutoTokenizer:
        @staticmethod
        def from_pretrained(model_name, **kwargs):
            raise RuntimeError("SECRET_TOKEN_OR_PATH")

    class FailingAutoModel:
        @staticmethod
        def from_pretrained(model_name, **kwargs):
            raise RuntimeError("SECRET_TOKEN_OR_PATH")

    monkeypatch.setitem(
        sys.modules,
        "transformers",
        SimpleNamespace(
            AutoTokenizer=FailingAutoTokenizer,
            AutoModel=FailingAutoModel,
        ),
    )

    failing_loader = BiomedicalEmbedder(config=EmbeddingConfig(device="cpu"))
    with pytest.raises(EmbeddingError) as load_err:
        failing_loader.embed_texts(["Clinical query."])
    assert load_err.value.code == "model_load_failed"
    assert "SECRET_TOKEN_OR_PATH" not in str(load_err.value)

    tok_fail_embedder = BiomedicalEmbedder(
        config=EmbeddingConfig(device="cpu"),
        tokenizer=_FakeTokenizer(fail=True),
        model=_FakeModel(),
    )
    with pytest.raises(EmbeddingError) as tok_err:
        tok_fail_embedder.embed_texts(["Patient text."])
    assert tok_err.value.code == "inference_failed"
    assert "sensitive tokenizer" not in str(tok_err.value)

    model_fail_embedder = BiomedicalEmbedder(
        config=EmbeddingConfig(device="cpu"),
        tokenizer=_FakeTokenizer(),
        model=_FakeModel(fail=True),
    )
    with pytest.raises(EmbeddingError) as model_err:
        model_fail_embedder.embed_texts(["Patient text."])
    assert model_err.value.code == "inference_failed"
    assert "sensitive forward pass" not in str(model_err.value)

    nan_embedder = BiomedicalEmbedder(
        config=EmbeddingConfig(device="cpu"),
        tokenizer=_FakeTokenizer(),
        model=_FakeModel(produce_nan=True),
    )
    with pytest.raises(EmbeddingError) as nan_err:
        nan_embedder.embed_texts(["Patient text."])
    assert nan_err.value.code == "inference_failed"

    dim_mismatch_embedder = BiomedicalEmbedder(
        config=EmbeddingConfig(device="cpu", expected_dimension=768),
        tokenizer=_FakeTokenizer(),
        model=_FakeModel(hidden_dim=4),
    )
    with pytest.raises(EmbeddingError) as dim_err:
        dim_mismatch_embedder.embed_texts(["Patient text."])
    assert dim_err.value.code == "dimension_mismatch"


def test_integrates_with_ingestion_document_chunks():
    doc = pymupdf.open()
    try:
        page = doc.new_page()
        page.insert_textbox(
            pymupdf.Rect(50, 50, 550, 750),
            "Hypertension management recommends lifestyle modification and monitoring.",
            fontsize=11,
        )
        pdf_bytes = doc.tobytes()
    finally:
        doc.close()

    ingestion_result = ingest_pdf_bytes(
        pdf_bytes,
        document_name="hypertension.pdf",
        source="mock_corpus",
    )
    embedder = BiomedicalEmbedder(
        config=EmbeddingConfig(device="cpu"),
        tokenizer=_FakeTokenizer(seq_len=4),
        model=_FakeModel(hidden_dim=768),
    )

    embedded = embedder.embed_chunks(ingestion_result.chunks)

    assert len(embedded) == len(ingestion_result.chunks) == 1
    assert embedded[0].dimension == 768
    assert embedded[0].chunk.document_name == "hypertension.pdf"
    assert embedded[0].chunk.source == "mock_corpus"
    assert embedded[0].chunk.page_number == 1
    assert embedded[0].chunk_id == ingestion_result.chunks[0].chunk_id


def test_default_embedder_caches_by_config(monkeypatch):
    embeddings._EMBEDDER_CACHE.clear()
    first = embeddings.get_default_embedder(EmbeddingConfig(batch_size=8))
    second = embeddings.get_default_embedder(EmbeddingConfig(batch_size=8))
    third = embeddings.get_default_embedder(EmbeddingConfig(batch_size=16))

    assert first is second
    assert first is not third
    embeddings._EMBEDDER_CACHE.clear()
