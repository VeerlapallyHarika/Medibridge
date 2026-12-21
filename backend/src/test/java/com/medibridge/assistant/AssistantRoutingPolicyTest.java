package com.medibridge.assistant;

import com.medibridge.assistant.agent.AssistantAgentType;
import com.medibridge.assistant.agent.AssistantRoutingDecision;
import com.medibridge.config.AppProperties;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class AssistantRoutingPolicyTest {

    @Test
    void hypertensionEducationQuestionRoutesToGeneralGuidance() {
        AssistantRoutingPolicy policy = policy(true, true, true);
        AssistantRoutingDecision decision = policy.decide(
                "What is hypertension? Explain its common causes, symptoms, and general prevention methods in simple language.",
                null,
                false
        );

        assertThat(decision.selectedAgents()).contains(AssistantAgentType.SAFETY, AssistantAgentType.GENERAL_GUIDANCE);
        assertThat(decision.selectedAgents()).doesNotContain(AssistantAgentType.SYMPTOM_ANALYSIS);
    }

    @Test
    void personalMildHeadacheRoutesToSymptomAnalysisNotGeneralGuidance() {
        AssistantRoutingPolicy policy = policy(true, true, true);
        AssistantRoutingDecision decision = policy.decide(
                "I have been experiencing a mild headache since yesterday. What could be some common causes, and what general self-care measures can I follow?",
                null,
                false
        );

        assertThat(decision.selectedAgents()).contains(AssistantAgentType.SAFETY, AssistantAgentType.SYMPTOM_ANALYSIS);
        assertThat(decision.selectedAgents()).doesNotContain(AssistantAgentType.GENERAL_GUIDANCE);
    }

    @Test
    void educationQuestionMentioningSymptomTermRoutesToGeneralGuidance() {
        AssistantRoutingPolicy policy = policy(true, true, true);
        AssistantRoutingDecision decision = policy.decide(
                "What is migraine? Explain its common causes, symptoms, and general prevention methods in simple language.",
                null,
                false
        );

        assertThat(decision.selectedAgents()).contains(AssistantAgentType.SAFETY, AssistantAgentType.GENERAL_GUIDANCE);
        assertThat(decision.selectedAgents()).doesNotContain(AssistantAgentType.SYMPTOM_ANALYSIS);
    }

    @Test
    void disabledGeneralGuidanceStillDetectsEducationIntentSoOrchestratorDoesNotMarkOutOfScope() {
        AssistantRoutingPolicy policy = policy(true, true, false);
        String msg = "What is hypertension? Explain its common causes, symptoms, and general prevention methods in simple language.";

        AssistantRoutingDecision decision = policy.decide(msg, null, false);
        AssistantRoutingPolicy.IntentSignals intents = policy.detectIntents(msg, null);

        assertThat(decision.selectedAgents())
                .contains(AssistantAgentType.SAFETY)
                .doesNotContain(AssistantAgentType.GENERAL_GUIDANCE);
        assertThat(intents.educationIntent()).isTrue();
    }

    @Test
    void trueOutOfScopeMessageSelectsOnlySafetyAndHasNoMedicalIntents() {
        AssistantRoutingPolicy policy = policy(true, true, true);
        String msg = "Book a flight to Paris and check hotel prices for next weekend.";

        AssistantRoutingDecision decision = policy.decide(msg, null, false);
        AssistantRoutingPolicy.IntentSignals intents = policy.detectIntents(msg, null);

        assertThat(decision.selectedAgents()).containsExactly(AssistantAgentType.SAFETY);
        assertThat(intents.symptomIntent()).isFalse();
        assertThat(intents.educationIntent()).isFalse();
        assertThat(intents.reportIntent()).isFalse();
    }

    @Test
    void emergencyShortCircuitsAllOptionalAgents() {
        AssistantRoutingPolicy policy = policy(true, true, true);
        AssistantRoutingDecision decision = policy.decide(
                "I have severe chest pain and difficulty breathing.",
                null,
                true
        );

        assertThat(decision.selectedAgents()).containsExactly(AssistantAgentType.SAFETY);
    }

    private AssistantRoutingPolicy policy(boolean enabled, boolean symptomEnabled, boolean generalEnabled) {
        AppProperties props = new AppProperties();
        props.getAssistant().setEnabled(enabled);
        props.getAssistant().setSymptomAnalysisAgentEnabled(symptomEnabled);
        props.getAssistant().setGeneralGuidanceAgentEnabled(generalEnabled);
        props.getAssistant().setReportAnalysisAgentEnabled(true);
        props.getAssistant().setKnowledgeRetrievalAgentEnabled(true);
        props.getAssistant().setExplainabilityAgentEnabled(true);
        return new AssistantRoutingPolicy(new AssistantFeatureGate(props));
    }
}
