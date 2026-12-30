package com.medibridge.assistant;

import com.medibridge.assistant.agent.AssistantAgentType;
import com.medibridge.config.AppProperties;
import com.medibridge.exception.ServiceUnavailableException;
import org.springframework.stereotype.Component;

/**
 * Central gate for the multi-agent assistant.
 *
 * <p>The module is dark by default. Safety-critical deterministic rules in the existing symptom and
 * appointment workflows are not controlled by this gate and remain independent of AI availability.</p>
 */
@Component
public class AssistantFeatureGate {

    private final AppProperties appProperties;

    public AssistantFeatureGate(AppProperties appProperties) {
        this.appProperties = appProperties;
    }

    public boolean isEnabled() {
        return appProperties.getAssistant().isEnabled();
    }

    /**
     * Returns true only when BOTH the master assistant flag and the internal
     * Python research AI configuration are explicitly enabled.
     */
    public boolean isResearchAiEnabled() {
        AppProperties.ResearchAi researchAi = appProperties.getResearchAi();
        return isEnabled() && researchAi != null && researchAi.isConfigured();
    }

    public boolean isLongTermMemoryEnabled() {
        return isEnabled() && appProperties.getAssistant().isLongTermMemoryEnabled();
    }

    public String routingPolicyVersion() {
        return appProperties.getAssistant().getRoutingPolicyVersion();
    }

    public String consentPolicyVersion() {
        return appProperties.getAssistant().getConsentPolicyVersion();
    }

    public int retentionDays() {
        return Math.max(1, appProperties.getAssistant().getRetentionDays());
    }

    public int maxAgentsPerRun() {
        return Math.max(1, appProperties.getAssistant().getMaxAgentsPerRun());
    }

    public int maxMessageChars() {
        return Math.max(1000, appProperties.getAssistant().getMaxMessageChars());
    }

    /**
     * Returns whether a given specialist may be selected in the current deployment.
     *
     * <p>SAFETY has no independent disable flag: when the assistant is enabled, deterministic safety
     * checks must remain available. Other capabilities require their explicit flag.</p>
     */
    public boolean isAgentEnabled(AssistantAgentType type) {
        if (!isEnabled() || type == null) {
            return false;
        }
        AppProperties.Assistant assistant = appProperties.getAssistant();
        return switch (type) {
            case SYMPTOM_ANALYSIS -> assistant.isSymptomAnalysisAgentEnabled();
            case REPORT_ANALYSIS -> assistant.isReportAnalysisAgentEnabled();
            case KNOWLEDGE_RETRIEVAL -> assistant.isKnowledgeRetrievalAgentEnabled();
            case RECOMMENDATION -> assistant.isRecommendationAgentEnabled();
            case EXPLAINABILITY -> assistant.isExplainabilityAgentEnabled();
            case GENERAL_GUIDANCE -> assistant.isGeneralGuidanceAgentEnabled();
            case SAFETY -> true;
        };
    }

    public void assertEnabled() {
        if (!isEnabled()) {
            throw new ServiceUnavailableException(
                    "The MediBridge multi-agent assistant is not enabled in this deployment.");
        }
    }

    public void assertAgentEnabled(AssistantAgentType type) {
        assertEnabled();
        if (!isAgentEnabled(type)) {
            throw new ServiceUnavailableException(
                    "The requested assistant capability is not enabled in this deployment.");
        }
    }
}
