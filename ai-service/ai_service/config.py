from dataclasses import dataclass
import os

from dotenv import load_dotenv

load_dotenv()


@dataclass(frozen=True)
class ModelConfig:
    clarifier: str
    rag_analyzer: str
    evidence_scanner: str
    data_fusion: str
    adaptive_optimizer: str


def _required(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(
            f"Missing {name}. Configure the paper-selected model identifier "
            "and provider access in ai-service/.env."
        )
    return value


def get_model_config() -> ModelConfig:
    return ModelConfig(
        clarifier=_required("CLARIFIER_MODEL"),
        rag_analyzer=_required("RAG_ANALYZER_MODEL"),
        evidence_scanner=_required("EVIDENCE_SCANNER_MODEL"),
        data_fusion=_required("DATA_FUSION_MODEL"),
        adaptive_optimizer=_required("ADAPTIVE_OPTIMIZER_MODEL"),
    )
