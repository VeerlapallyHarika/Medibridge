package com.medibridge.assistant.agent;

/**
 * Capabilities used by adaptive routing to decide which agents are relevant for a request.
 */
public enum AssistantCapability {
    SYMPTOM_ANALYSIS,
    REPORT_ANALYSIS,
    KNOWLEDGE_RETRIEVAL,
    CARE_RECOMMENDATION,
    EXPLANATION,
    GENERAL_GUIDANCE,
    EMERGENCY_SCREENING
}
