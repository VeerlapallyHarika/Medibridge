package com.medibridge.assistant.agent;

/**
 * Stable identifiers for the specialist agents that the orchestrator may select.
 *
 * <p>The orchestrator itself is not an agent. Emergency enforcement remains deterministic and is not
 * delegated to an LLM-backed implementation.</p>
 */
public enum AssistantAgentType {
    SYMPTOM_ANALYSIS,
    REPORT_ANALYSIS,
    KNOWLEDGE_RETRIEVAL,
    RECOMMENDATION,
    EXPLAINABILITY,
    GENERAL_GUIDANCE,
    SAFETY
}
