from crewai import Agent, LLM

from .config import ModelConfig


def _llm(model: str, api_key_env: str) -> LLM:
    # Provider-specific credentials are read by CrewAI/LiteLLM from the
    # environment. The model string must use the provider's supported format.
    import os

    api_key = os.getenv(api_key_env, "").strip()
    if api_key:
        return LLM(model=model, api_key=api_key, temperature=0.1)
    return LLM(model=model, temperature=0.1)


def build_agents(models: ModelConfig) -> dict[str, Agent]:
    return {
        "clarifier": Agent(
            role="Clinical Text Clarifier Agent",
            goal=(
                "Convert the patient's natural-language concern into a concise, "
                "structured and unambiguous clinical-information summary. "
                "Identify missing information without inventing symptoms."
            ),
            backstory=(
                "You clarify patient-provided information for a clinical "
                "decision-support workflow. You do not diagnose or prescribe."
            ),
            llm=_llm(models.clarifier, "CLARIFIER_API_KEY"),
            verbose=False,
            allow_delegation=False,
        ),
        "rag_analyzer": Agent(
            role="Symptom RAG Analyzer Agent",
            goal=(
                "Analyze the clarified concern against supplied biomedical "
                "retrieval context. Explicitly distinguish supported findings "
                "from missing evidence."
            ),
            backstory=(
                "You are a biomedical evidence analysis agent. In this first "
                "milestone, use only the context supplied to you; do not claim "
                "that a live vector database was queried."
            ),
            llm=_llm(models.rag_analyzer, "RAG_ANALYZER_API_KEY"),
            verbose=False,
            allow_delegation=False,
        ),
        "evidence_scanner": Agent(
            role="Evidence-Based Scanner Agent",
            goal=(
                "Review the supplied evidence summary for relevance, source "
                "quality, recency, agreement, and limitations. Never fabricate "
                "citations or claim to have searched sources not supplied."
            ),
            backstory=(
                "You assess biomedical evidence and clearly flag uncertainty "
                "and unsupported statements."
            ),
            llm=_llm(models.evidence_scanner, "EVIDENCE_SCANNER_API_KEY"),
            verbose=False,
            allow_delegation=False,
        ),
        "data_fusion": Agent(
            role="Clinical Data Fusion Agent",
            goal=(
                "Combine the clarified concern, analysis, and evidence review "
                "into a patient-friendly decision-support summary with "
                "traceable supporting evidence and explicit limitations."
            ),
            backstory=(
                "You synthesize the outputs of specialist agents. You do not "
                "provide a definitive diagnosis or replace a clinician."
            ),
            llm=_llm(models.data_fusion, "DATA_FUSION_API_KEY"),
            verbose=False,
            allow_delegation=False,
        ),
        "adaptive_optimizer": Agent(
            role="Adaptive Optimizer Agent",
            goal=(
                "Assess whether the supplied analysis is sufficiently supported "
                "or whether additional evidence retrieval or clarification is "
                "needed. Give a structured stop/retrieve recommendation and "
                "state the reason."
            ),
            backstory=(
                "You quality-check evidence coverage and uncertainty. You must "
                "not invent a confidence score or claim that another retrieval "
                "iteration occurred."
            ),
            llm=_llm(models.adaptive_optimizer, "ADAPTIVE_OPTIMIZER_API_KEY"),
            verbose=False,
            allow_delegation=False,
        ),
    }
