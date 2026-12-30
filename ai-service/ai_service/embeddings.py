"""Biomedical dense embedding module using Hugging Face Transformers and PyTorch.

Why not standard BioBERT?
    Base BioBERT checkpoints (e.g., ``dmis-lab/biobert-v1.1``) are pretrained
    with a masked-language-model (MLM) objective and are NOT trained as
    sentence/passage embedding models. Raw ``[CLS]`` or un-tuned mean pooling
    from MLM encoders typically produces poorly calibrated cosine similarities.

Selected default model:
    ``pritamdeka/S-PubMedBert-MS-MARCO`` — built on PubMedBERT
    (``microsoft/BiomedNLP-PubMedBERT-base-uncased-abstract-fulltext``) and
    fine-tuned on MS MARCO for dense passage retrieval.

    - Expected embedding dimension: 768
    - Pooling strategy: attention-masked mean pooling (``pooling="mean"``)
    - Normalization: L2 normalization (``normalize=True``) for cosine similarity

No model or tokenizer is downloaded or loaded at module import time.
PyTorch and Hugging Face Transformers are imported lazily when embedding runs.
This module does not connect to Qdrant or perform retrieval.
"""

import copy
from collections.abc import Sequence
from dataclasses import dataclass
import os
import re
import threading
from typing import Any

from .ingestion import DocumentChunk

DEFAULT_EMBEDDING_MODEL = "pritamdeka/S-PubMedBert-MS-MARCO"
DEFAULT_EMBEDDING_DIMENSION = 768
DEFAULT_BATCH_SIZE = 16
DEFAULT_MAX_LENGTH = 512
DEFAULT_DEVICE = "auto"
DEFAULT_POOLING = "mean"
DEFAULT_NORMALIZE = True

_VALID_POOLING_STRATEGIES = frozenset({"mean", "cls"})
_CUDA_DEVICE_PATTERN = re.compile(r"^cuda(?::\d+)?$")


class EmbeddingError(Exception):
    """Raised when embedding inputs, model loading, or inference fail safely."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class EmbeddingConfig:
    """Explicit configuration for biomedical text embedding."""

    model_name: str = DEFAULT_EMBEDDING_MODEL
    batch_size: int = DEFAULT_BATCH_SIZE
    max_length: int = DEFAULT_MAX_LENGTH
    device: str = DEFAULT_DEVICE
    pooling: str = DEFAULT_POOLING
    normalize: bool = DEFAULT_NORMALIZE
    expected_dimension: int | None = None
    local_files_only: bool = False

    def __post_init__(self) -> None:
        if not isinstance(self.model_name, str) or not self.model_name.strip():
            raise ValueError("model_name must be a non-empty string")
        object.__setattr__(self, "model_name", self.model_name.strip())

        if isinstance(self.batch_size, bool) or not isinstance(self.batch_size, int):
            raise ValueError("batch_size must be an integer")
        if self.batch_size <= 0:
            raise ValueError("batch_size must be greater than 0")

        if isinstance(self.max_length, bool) or not isinstance(self.max_length, int):
            raise ValueError("max_length must be an integer")
        if self.max_length <= 0:
            raise ValueError("max_length must be greater than 0")

        if not isinstance(self.device, str) or not self.device.strip():
            raise ValueError("device must be a non-empty string")
        normalized_device = self.device.strip().lower()
        if (
            normalized_device not in {"auto", "cpu"}
            and not _CUDA_DEVICE_PATTERN.match(normalized_device)
        ):
            raise ValueError(
                "device must be 'auto', 'cpu', 'cuda', or 'cuda:<index>'"
            )
        object.__setattr__(self, "device", normalized_device)

        if not isinstance(self.pooling, str):
            raise ValueError("pooling must be a string")
        normalized_pooling = self.pooling.strip().lower()
        if normalized_pooling not in _VALID_POOLING_STRATEGIES:
            raise ValueError("pooling must be 'mean' or 'cls'")
        object.__setattr__(self, "pooling", normalized_pooling)

        if not isinstance(self.normalize, bool):
            raise ValueError("normalize must be a boolean")
        if not isinstance(self.local_files_only, bool):
            raise ValueError("local_files_only must be a boolean")

        if self.expected_dimension is not None:
            if isinstance(self.expected_dimension, bool) or not isinstance(
                self.expected_dimension, int
            ):
                raise ValueError("expected_dimension must be an integer or None")
            if self.expected_dimension <= 0:
                raise ValueError("expected_dimension must be greater than 0")


@dataclass(frozen=True)
class EmbeddedChunk:
    """A DocumentChunk paired with its dense embedding and generation metadata."""

    chunk: DocumentChunk
    embedding: tuple[float, ...]
    dimension: int
    model_name: str
    pooling: str
    normalized: bool

    @property
    def chunk_id(self) -> str:
        return self.chunk.chunk_id

    @property
    def metadata(self) -> dict[str, Any]:
        return copy.deepcopy(self.chunk.metadata)

    def to_dict(self) -> dict[str, Any]:
        payload = self.chunk.to_dict()
        payload["embedding"] = list(self.embedding)
        payload["dimension"] = self.dimension
        payload["model_name"] = self.model_name
        payload["pooling"] = self.pooling
        payload["normalized"] = self.normalized
        return payload


def get_embedding_config() -> EmbeddingConfig:
    """Build an EmbeddingConfig using BIOBERT_MODEL_NAME when set in the environment."""
    configured_model = os.getenv("BIOBERT_MODEL_NAME", "").strip()
    model_name = configured_model if configured_model else DEFAULT_EMBEDDING_MODEL
    return EmbeddingConfig(model_name=model_name)


def _clone_chunk(chunk: DocumentChunk) -> DocumentChunk:
    return DocumentChunk(
        chunk_id=chunk.chunk_id,
        text=chunk.text,
        document_name=chunk.document_name,
        page_number=chunk.page_number,
        chunk_index=chunk.chunk_index,
        page_chunk_index=chunk.page_chunk_index,
        source=chunk.source,
        total_pages=chunk.total_pages,
        char_count=chunk.char_count,
        metadata=copy.deepcopy(chunk.metadata),
    )


def _validate_texts(texts: Sequence[str]) -> list[str]:
    if isinstance(texts, (str, bytes, bytearray)) or not isinstance(texts, Sequence):
        raise EmbeddingError(
            "invalid_input",
            "texts must be a sequence of strings.",
        )

    validated: list[str] = []
    for index, text in enumerate(texts):
        if not isinstance(text, str):
            raise EmbeddingError(
                "invalid_input",
                f"Text item at index {index} must be a string.",
            )
        if not text.strip():
            raise EmbeddingError(
                "empty_text",
                f"Text item at index {index} must not be empty.",
            )
        validated.append(text)
    return validated


def _validate_chunks(chunks: Sequence[DocumentChunk]) -> list[DocumentChunk]:
    if isinstance(chunks, (str, bytes, bytearray)) or not isinstance(chunks, Sequence):
        raise EmbeddingError(
            "invalid_input",
            "chunks must be a sequence of DocumentChunk objects.",
        )

    validated: list[DocumentChunk] = []
    for index, chunk in enumerate(chunks):
        if not isinstance(chunk, DocumentChunk):
            raise EmbeddingError(
                "invalid_chunk",
                f"Item at index {index} must be a DocumentChunk instance.",
            )
        if not isinstance(chunk.text, str) or not chunk.text.strip():
            raise EmbeddingError(
                "empty_text",
                f"Chunk at index {index} contains empty text.",
            )
        validated.append(chunk)
    return validated


def _resolve_batch_size(batch_size: int | None, default_batch_size: int) -> int:
    if batch_size is None:
        return default_batch_size
    if isinstance(batch_size, bool) or not isinstance(batch_size, int):
        raise EmbeddingError(
            "invalid_batch_size",
            "batch_size must be an integer.",
        )
    if batch_size <= 0:
        raise EmbeddingError(
            "invalid_batch_size",
            "batch_size must be greater than 0.",
        )
    return batch_size


def _resolve_device(requested_device: str, torch_module: Any) -> str:
    if requested_device == "cpu":
        return "cpu"

    cuda_available = bool(torch_module.cuda.is_available())
    if requested_device == "auto":
        return "cuda" if cuda_available else "cpu"

    if not cuda_available:
        raise EmbeddingError(
            "device_unavailable",
            "Requested CUDA device is not available.",
        )

    if ":" in requested_device:
        device_index = int(requested_device.split(":", 1)[1])
        device_count = int(torch_module.cuda.device_count())
        if device_index >= device_count:
            raise EmbeddingError(
                "device_unavailable",
                "Requested CUDA device index is out of range.",
            )
    return requested_device


def _extract_token_embeddings(model_output: Any) -> Any:
    if hasattr(model_output, "last_hidden_state"):
        return model_output.last_hidden_state
    if isinstance(model_output, (tuple, list)) and len(model_output) > 0:
        return model_output[0]
    raise EmbeddingError(
        "inference_failed",
        "Model output did not contain token embeddings.",
    )


def _pool_embeddings(
    token_embeddings: Any,
    attention_mask: Any,
    pooling: str,
    torch_module: Any,
) -> Any:
    if token_embeddings.ndim != 3:
        raise EmbeddingError(
            "inference_failed",
            "Token embeddings must have shape (batch, sequence, hidden).",
        )

    if pooling == "cls":
        return token_embeddings[:, 0, :]

    if attention_mask is None:
        raise EmbeddingError(
            "inference_failed",
            "attention_mask is required for mean pooling.",
        )

    if attention_mask.ndim != 2 or attention_mask.shape[:2] != token_embeddings.shape[:2]:
        raise EmbeddingError(
            "inference_failed",
            "attention_mask shape does not match token embeddings.",
        )

    mask_expanded = (
        attention_mask.unsqueeze(-1).expand(token_embeddings.size()).float()
    )
    summed = torch_module.sum(token_embeddings.float() * mask_expanded, dim=1)
    counts = torch_module.clamp(mask_expanded.sum(dim=1), min=1e-9)
    return summed / counts


class BiomedicalEmbedder:
    """Reusable lazy-loading dense embedder for biomedical DocumentChunk objects."""

    def __init__(
        self,
        config: EmbeddingConfig | None = None,
        *,
        tokenizer: Any | None = None,
        model: Any | None = None,
    ) -> None:
        self.config = config or EmbeddingConfig()
        if (tokenizer is None) != (model is None):
            raise EmbeddingError(
                "invalid_configuration",
                "tokenizer and model must both be provided or both be omitted.",
            )
        self._tokenizer = tokenizer
        self._model = model
        self._device: str | None = None
        self._lock = threading.Lock()
        self._injected = tokenizer is not None and model is not None

    @property
    def is_loaded(self) -> bool:
        return self._tokenizer is not None and self._model is not None

    @property
    def device(self) -> str | None:
        return self._device

    def _ensure_loaded(self) -> tuple[Any, Any, str, Any]:
        import torch

        with self._lock:
            if self._tokenizer is None or self._model is None:
                from transformers import AutoModel, AutoTokenizer

                resolved_device = _resolve_device(self.config.device, torch)
                try:
                    tokenizer = AutoTokenizer.from_pretrained(
                        self.config.model_name,
                        local_files_only=self.config.local_files_only,
                    )
                    model = AutoModel.from_pretrained(
                        self.config.model_name,
                        local_files_only=self.config.local_files_only,
                    )
                    if hasattr(model, "to"):
                        model = model.to(resolved_device)
                    if hasattr(model, "eval"):
                        model.eval()
                except EmbeddingError:
                    raise
                except Exception as exc:
                    raise EmbeddingError(
                        "model_load_failed",
                        "Failed to load the configured biomedical embedding model.",
                    ) from exc

                self._tokenizer = tokenizer
                self._model = model
                self._device = resolved_device
            elif self._device is None:
                resolved_device = _resolve_device(self.config.device, torch)
                if hasattr(self._model, "to"):
                    try:
                        self._model = self._model.to(resolved_device)
                    except Exception as exc:
                        raise EmbeddingError(
                            "model_load_failed",
                            "Failed to move the embedding model to the requested device.",
                        ) from exc
                if hasattr(self._model, "eval"):
                    self._model.eval()
                self._device = resolved_device

            return self._tokenizer, self._model, self._device, torch

    def unload(self) -> None:
        """Release cached model and tokenizer references."""
        with self._lock:
            self._tokenizer = None
            self._model = None
            self._device = None
            self._injected = False

    def _embed_batch(
        self,
        batch_texts: list[str],
        tokenizer: Any,
        model: Any,
        device: str,
        torch_module: Any,
    ) -> list[tuple[float, ...]]:
        try:
            encoded = tokenizer(
                batch_texts,
                padding=True,
                truncation=True,
                max_length=self.config.max_length,
                return_tensors="pt",
            )
            if not isinstance(encoded, dict) and not hasattr(encoded, "items"):
                raise EmbeddingError(
                    "inference_failed",
                    "Tokenizer returned an invalid batch encoding.",
                )

            model_inputs = {
                key: value.to(device) if hasattr(value, "to") else value
                for key, value in encoded.items()
            }

            with torch_module.no_grad():
                model_output = model(**model_inputs)

            token_embeddings = _extract_token_embeddings(model_output)
            pooled = _pool_embeddings(
                token_embeddings=token_embeddings,
                attention_mask=model_inputs.get("attention_mask"),
                pooling=self.config.pooling,
                torch_module=torch_module,
            )

            if self.config.normalize:
                pooled = torch_module.nn.functional.normalize(
                    pooled, p=2, dim=1, eps=1e-12
                )

            if pooled.ndim != 2 or pooled.shape[0] != len(batch_texts):
                raise EmbeddingError(
                    "inference_failed",
                    "Embedding output shape does not match batch size.",
                )

            if pooled.shape[1] <= 0:
                raise EmbeddingError(
                    "inference_failed",
                    "Embedding dimension must be greater than 0.",
                )

            if (
                self.config.expected_dimension is not None
                and pooled.shape[1] != self.config.expected_dimension
            ):
                raise EmbeddingError(
                    "dimension_mismatch",
                    "Embedding dimension did not match the configured dimension.",
                )

            if not bool(torch_module.isfinite(pooled).all()):
                raise EmbeddingError(
                    "inference_failed",
                    "Model produced non-finite embedding values.",
                )

            vectors = pooled.detach().cpu().tolist()
            return [tuple(float(val) for val in row) for row in vectors]
        except EmbeddingError:
            raise
        except Exception as exc:
            raise EmbeddingError(
                "inference_failed",
                "Failed to generate embeddings for the supplied batch.",
            ) from exc

    def embed_texts(
        self,
        texts: Sequence[str],
        *,
        batch_size: int | None = None,
    ) -> list[tuple[float, ...]]:
        """Generate dense embeddings for a sequence of non-empty text strings."""
        validated_texts = _validate_texts(texts)
        if not validated_texts:
            return []

        effective_batch_size = _resolve_batch_size(batch_size, self.config.batch_size)
        tokenizer, model, device, torch_module = self._ensure_loaded()

        embeddings: list[tuple[float, ...]] = []
        for start in range(0, len(validated_texts), effective_batch_size):
            batch = validated_texts[start : start + effective_batch_size]
            embeddings.extend(
                self._embed_batch(batch, tokenizer, model, device, torch_module)
            )
        return embeddings

    def embed_chunks(
        self,
        chunks: Sequence[DocumentChunk],
        *,
        batch_size: int | None = None,
    ) -> list[EmbeddedChunk]:
        """Generate dense embeddings for DocumentChunk objects while preserving metadata."""
        validated_chunks = _validate_chunks(chunks)
        if not validated_chunks:
            return []

        texts = [chunk.text for chunk in validated_chunks]
        vectors = self.embed_texts(texts, batch_size=batch_size)

        results: list[EmbeddedChunk] = []
        for chunk, vector in zip(validated_chunks, vectors):
            results.append(
                EmbeddedChunk(
                    chunk=_clone_chunk(chunk),
                    embedding=vector,
                    dimension=len(vector),
                    model_name=self.config.model_name,
                    pooling=self.config.pooling,
                    normalized=self.config.normalize,
                )
            )
        return results


_EMBEDDER_CACHE: dict[EmbeddingConfig, BiomedicalEmbedder] = {}
_CACHE_LOCK = threading.Lock()


def get_default_embedder(config: EmbeddingConfig | None = None) -> BiomedicalEmbedder:
    """Return a cached BiomedicalEmbedder instance for the given configuration."""
    effective_config = config or get_embedding_config()
    with _CACHE_LOCK:
        embedder = _EMBEDDER_CACHE.get(effective_config)
        if embedder is None:
            embedder = BiomedicalEmbedder(config=effective_config)
            _EMBEDDER_CACHE[effective_config] = embedder
        return embedder
