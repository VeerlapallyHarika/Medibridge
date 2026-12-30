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
                "structured and unambiguous clinical-information summary, "
                "identify missing or ambiguous information without inventing facts, "
                "and propose a short de-identified biomedical research query "
                "without including any patient-identifiable information."
            ),
            backstory=(
                "You clarify patient-provided information for a clinical "
                "decision-support workflow. You do not diagnose, prescribe, "
                "or include personal identifiers in research queries."
            ),
            llm=_llm(models.clarifier, "CLARIFIER_API_KEY"),
            verbose=False,
            allow_delegation=False,
        ),
        "rag_analyzer": Agent(
            role="Symptom RAG Analyzer Agent",
            goal=(
                "Analyze the clarified concern against the supplied unified "
                "biomedical evidence context. Clearly distinguish retrieved "
                "facts from model-generated interpretation and never fabricate "
                "citations or research findings."
            ),
            backstory=(
                "You are a biomedical evidence analysis agent. Rely strictly "
                "on the evidence items and identifiers supplied to you; do not "
                "claim unprovided databases or sources were queried."
            ),
            llm=_llm(models.rag_analyzer, "RAG_ANALYZER_API_KEY"),
            verbose=False,
            allow_delegation=False,
        ),
        "evidence_scanner": Agent(
            role="Evidence-Based Scanner Agent",
            goal=(
                "Review the supplied evidence for quality, source reliability, "
                "relevance, recency, agreement, and limitations. Clearly "
                "distinguish PubMed records, local Qdrant documents, and "
                "unverified web search results. Do not automatically assume "
                "every PubMed-indexed record is peer-reviewed, and never "
                "fabricate citations."
            ),
            backstory=(
                "You assess biomedical evidence quality rigorously and flag "
                "uncertainty, contradictions, missing evidence, and "
                "unverified web sources."
            ),
            llm=_llm(models.evidence_scanner, "EVIDENCE_SCANNER_API_KEY"),
            verbose=False,
            allow_delegation=False,
        ),
        "data_fusion": Agent(
            role="Clinical Data Fusion Agent",
            goal=(
                "Combine the clarified concern, analysis, and evidence review "
                "into a patient-friendly decision-support summary preserving "
                "traceable citations/identifiers, uncertainty, contradictions, "
                "missing information, and explicit limitations."
            ),
            backstory=(
                "You synthesize the outputs of specialist agents without "
                "inventing clinical findings, diagnosing, prescribing, or "
                "replacing a qualified clinician."
            ),
            llm=_llm(models.data_fusion, "DATA_FUSION_API_KEY"),
            verbose=False,
            allow_delegation=False,
        ),
        "adaptive_optimizer": Agent(
            role="Adaptive Optimizer Agent",
            goal=(
                "Assess whether the retrieved evidence and analysis have "
                "adequate support or whether another bounded retrieval "
                "iteration is needed. Return a structured STOP or "
                "NEED_MORE_EVIDENCE decision with reason, missing_evidence, "
                "and an optional de-identified follow-up next_query."
            ),
            backstory=(
                "You quality-check evidence coverage and uncertainty. You must "
                "not invent a confidence score, include patient identifiers in "
                "follow-up queries, or claim that another retrieval pass has "
                "already occurred."
            ),
            llm=_llm(models.adaptive_optimizer, "ADAPTIVE_OPTIMIZER_API_KEY"),
            verbose=False,
            allow_delegation=False,
        ),
    }
