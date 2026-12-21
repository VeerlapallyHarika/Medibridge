package com.medibridge.assistant;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.medibridge.assistant.agent.AssistantAgentType;
import com.medibridge.assistant.agent.AssistantRoutingDecision;
import com.medibridge.assistant.conversation.AssistantConversationRepository;
import com.medibridge.assistant.conversation.AssistantMessage;
import com.medibridge.assistant.conversation.AssistantMessageRepository;
import com.medibridge.assistant.conversation.AssistantMessageRole;
import com.medibridge.assistant.run.AssistantRun;
import com.medibridge.assistant.run.AssistantRunRepository;
import com.medibridge.assistant.run.AssistantRunStatus;
import com.medibridge.support.MockAiProvider;
import com.medibridge.support.MockAiProviderConfiguration;
import com.medibridge.user.User;
import com.medibridge.user.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(MockAiProviderConfiguration.class)
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:assistant_phase1_test;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
        "app.assistant.enabled=true",
        "app.assistant.symptom-analysis-agent-enabled=true",
        "app.assistant.general-guidance-agent-enabled=true",
        "app.assistant.report-analysis-agent-enabled=false",
        "app.assistant.knowledge-retrieval-agent-enabled=false",
        "app.assistant.explainability-agent-enabled=false",
        "app.ai.provider=mock",
        "app.ai.model=mock-model",
        "app.ai.api-key=test-key",
        "app.ai.base-url=http://localhost/unused",
        "app.ai.max-requests-per-minute=120"
})
class AssistantPhase1IntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private MockAiProvider mockAiProvider;
    @Autowired private AssistantPersistenceService persistenceService;
    @Autowired private AssistantConversationRepository conversationRepository;
    @Autowired private AssistantMessageRepository messageRepository;
    @Autowired private AssistantRunRepository runRepository;
    @Autowired private AssistantRetentionService retentionService;
    @Autowired private UserRepository userRepository;

    @BeforeEach
    void resetAi() {
        mockAiProvider.reset();
    }

    @Test
    void emergencyEscalatesLocallyWithoutConsentOrLlm() throws Exception {
        Session session = registerAndLogin("emergency");
        String conversationId = createConversation(session.token());

        JsonNode response = sendMessage(session.token(), conversationId, Map.of(
                "message", "I have severe chest pressure and trouble breathing right now",
                "aiConsentGranted", false,
                "symptomContext", symptomContext(
                        "Persistent chest pressure and difficulty breathing",
                        "30 minutes",
                        "SEVERE",
                        48,
                        true,
                        true,
                        false,
                        false,
                        false,
                        false)
        ));

        assertThat(response.get("responseType").asText()).isEqualTo("EMERGENCY_ESCALATION");
        assertThat(response.get("urgencyLevel").asText()).isEqualTo("EMERGENCY");
        assertThat(response.get("emergencyAlertTriggered").asBoolean()).isTrue();
        assertThat(response.get("aiConsentGranted").asBoolean()).isFalse();
        assertThat(response.get("llmUsed").asBoolean()).isFalse();
        assertThat(strings(response.get("selectedAgents"))).containsExactly("SAFETY");
        assertThat(strings(response.get("executedAgents"))).containsExactly("SAFETY");
        assertThat(mockAiProvider.callCount()).isZero();

        JsonNode structured = response.get("structuredOutput");
        assertThat(structured.get("screeningType").asText()).isEqualTo("DETERMINISTIC_LOCAL_RULES");
        assertThat(structured.get("aiUsed").asBoolean()).isFalse();
        assertThat(structured.get("retentionDays").asInt()).isEqualTo(90);
        assertThat(structured.get("retentionNote").asText()).contains("deleted after 90 days");
        assertThat(structured.get("keyPoints").toString()).contains("chest pain");

        AssistantRun run = runRepository.findById(response.get("runId").asText()).orElseThrow();
        assertThat(run.getStatus()).isEqualTo(AssistantRunStatus.COMPLETED);
        assertThat(run.isConsentGranted()).isFalse();
        assertThat(run.isLlmUsed()).isFalse();
        assertThat(run.getAgentResultsJson()).contains("SAFETY").doesNotContain("SYMPTOM_ANALYSIS");

        JsonNode messages = getMessages(session.token(), conversationId);
        assertThat(messages.size()).isEqualTo(2);
        assertThat(messages.get(1).get("contentFormat").asText()).isEqualTo("STRUCTURED_GUIDANCE");
        assertThat(messages.get(1).get("structuredOutput").get("screeningType").asText())
                .isEqualTo("DETERMINISTIC_LOCAL_RULES");
    }

    @Test
    void generalGuidanceUsesAiOnlyAfterConsentAndReturnsLimitationsAndNextSteps() throws Exception {
        mockAiProvider.enqueueContent(generalGuidanceJson());
        Session session = registerAndLogin("general");
        String conversationId = createConversation(session.token());

        JsonNode response = sendMessage(session.token(), conversationId, Map.of(
                "message", "What is a healthy diet for someone with high blood pressure?",
                "aiConsentGranted", true
        ));

        assertThat(response.get("responseType").asText()).isEqualTo("GENERAL_GUIDANCE");
        assertThat(response.get("llmUsed").asBoolean()).isTrue();
        assertThat(response.get("aiConsentGranted").asBoolean()).isTrue();
        assertThat(strings(response.get("selectedAgents")))
                .containsExactly("SAFETY", "GENERAL_GUIDANCE");
        assertThat(strings(response.get("executedAgents")))
                .containsExactly("SAFETY", "GENERAL_GUIDANCE");
        assertThat(strings(response.get("limitations"))).isNotEmpty();
        assertThat(strings(response.get("nextSteps"))).isNotEmpty();
        assertThat(response.get("summary").asText()).contains("general health information");
        assertThat(mockAiProvider.callCount()).isEqualTo(1);

        AssistantRun run = runRepository.findById(response.get("runId").asText()).orElseThrow();
        assertThat(run.isConsentGranted()).isTrue();
        assertThat(run.isLlmUsed()).isTrue();
        assertThat(run.getConsentPolicyVersion()).isEqualTo("assistant-consent-v1");
        assertThat(run.getModel()).isEqualTo("mock-model");
        assertThat(run.getAgentResultsJson()).contains("SAFETY", "GENERAL_GUIDANCE");
    }

    @Test
    void generalGuidanceWithoutConsentDoesNotCallAi() throws Exception {
        Session session = registerAndLogin("general-consent");
        String conversationId = createConversation(session.token());

        JsonNode response = sendMessage(session.token(), conversationId, Map.of(
                "message", "How can I prevent type 2 diabetes?",
                "aiConsentGranted", false
        ));

        assertThat(response.get("responseType").asText()).isEqualTo("CONSENT_REQUIRED");
        assertThat(response.get("aiConsentGranted").asBoolean()).isFalse();
        assertThat(response.get("llmUsed").asBoolean()).isFalse();
        assertThat(response.get("runStatus").asText()).isEqualTo("BLOCKED");
        assertThat(response.get("structuredOutput").get("consentRequired").asBoolean()).isTrue();
        assertThat(mockAiProvider.callCount()).isZero();
    }

    @Test
    void missingSymptomInformationProducesClarificationInsteadOfInventingValues() throws Exception {
        Session session = registerAndLogin("clarification");
        String conversationId = createConversation(session.token());

        JsonNode response = sendMessage(session.token(), conversationId, Map.of(
                "message", "I have had a headache for two days",
                "aiConsentGranted", true
        ));

        assertThat(response.get("responseType").asText()).isEqualTo("CLARIFICATION");
        assertThat(response.get("runStatus").asText()).isEqualTo("BLOCKED");
        assertThat(response.get("llmUsed").asBoolean()).isFalse();
        assertThat(strings(response.get("executedAgents")))
                .containsExactly("SAFETY", "SYMPTOM_ANALYSIS");
        assertThat(strings(response.get("structuredOutput").get("missingFields")))
                .contains("duration", "severity", "age", "redFlagChecklist");
        assertThat(response.get("message").get("content").asText())
                .contains("will not guess missing clinical details");
        assertThat(mockAiProvider.callCount()).isZero();
    }

    @Test
    void completeSymptomContextReusesExistingAssessmentAndReturnsStructuredGuidance() throws Exception {
        mockAiProvider.enqueueContent(symptomAssessmentJson());
        Session session = registerAndLogin("symptom");
        String conversationId = createConversation(session.token());

        JsonNode response = sendMessage(session.token(), conversationId, Map.of(
                "message", "I have had a mild headache and nausea for two days",
                "aiConsentGranted", true,
                "symptomContext", symptomContext(
                        "Persistent mild headache with nausea",
                        "2 days",
                        "MILD",
                        30,
                        false,
                        false,
                        false,
                        false,
                        false,
                        false)
        ));

        assertThat(response.get("responseType").asText()).isEqualTo("SYMPTOM_ASSESSMENT");
        assertThat(response.get("urgencyLevel").asText()).isEqualTo("ROUTINE_CARE");
        assertThat(response.get("emergencyAlertTriggered").asBoolean()).isFalse();
        assertThat(response.get("llmUsed").asBoolean()).isTrue();
        assertThat(strings(response.get("executedAgents")))
                .containsExactly("SAFETY", "SYMPTOM_ANALYSIS");
        assertThat(strings(response.get("nextSteps"))).isNotEmpty();
        assertThat(strings(response.get("questionsForDoctor"))).isNotEmpty();
        assertThat(response.get("structuredOutput").get("sessionId").asText()).isNotBlank();
        assertThat(response.get("structuredOutput").get("disclaimer").asText())
                .containsIgnoringCase("not a medical diagnosis");
        assertThat(mockAiProvider.callCount()).isEqualTo(1);

        AssistantRun run = runRepository.findById(response.get("runId").asText()).orElseThrow();
        assertThat(run.getStatus()).isEqualTo(AssistantRunStatus.COMPLETED);
        assertThat(run.isConsentGranted()).isTrue();
        assertThat(run.isLlmUsed()).isTrue();
    }

    @Test
    void malformedAiOutputFallsBackWithoutInventingClinicalGuidance() throws Exception {
        mockAiProvider.enqueueContent("this-is-not-json");
        Session session = registerAndLogin("malformed");
        String conversationId = createConversation(session.token());

        JsonNode response = sendMessage(session.token(), conversationId, Map.of(
                "message", "What are general ways to improve sleep quality?",
                "aiConsentGranted", true
        ));

        assertThat(response.get("responseType").asText()).isEqualTo("AI_UNAVAILABLE");
        assertThat(response.get("runStatus").asText()).isEqualTo("PARTIAL");
        assertThat(response.get("llmUsed").asBoolean()).isFalse();
        assertThat(response.get("structuredOutput").get("aiUnavailable").asBoolean()).isTrue();
        assertThat(response.get("message").get("content").asText())
                .contains("No AI-generated health information was produced");
        assertThat(mockAiProvider.callCount()).isEqualTo(1);
    }

    @Test
    void conversationsAndMessagesRemainPatientScoped() throws Exception {
        Session first = registerAndLogin("scope-one");
        Session second = registerAndLogin("scope-two");
        String conversationId = createConversation(first.token());

        mockMvc.perform(get("/api/v1/patient/assistant/conversations/" + conversationId + "/messages")
                        .header("Authorization", "Bearer " + second.token()))
                .andExpect(status().isNotFound());

        mockMvc.perform(post("/api/v1/patient/assistant/conversations/" + conversationId + "/messages")
                        .header("Authorization", "Bearer " + second.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "message", "Can I read this conversation?",
                                "aiConsentGranted", false))))
                .andExpect(status().isNotFound());

        JsonNode secondConversations = objectMapper.readTree(
                mockMvc.perform(get("/api/v1/patient/assistant/conversations")
                                .header("Authorization", "Bearer " + second.token()))
                        .andExpect(status().isOk())
                        .andReturn().getResponse().getContentAsString());
        assertThat(secondConversations.size()).isZero();
    }

    @Test
    void mildHeadacheWithoutRedFlagsDoesNotTriggerEmergencyOrChestPain() throws Exception {
        mockAiProvider.enqueueContent(symptomAssessmentJson());
        Session session = registerAndLogin("mild-headache");
        String conversationId = createConversation(session.token());

        JsonNode response = sendMessage(session.token(), conversationId, Map.of(
                "message", "I have a mild headache since yesterday. No other symptoms. I slept poorly and feel a bit tired.",
                "aiConsentGranted", true,
                "symptomContext", symptomContext(
                        "Mild headache since yesterday, slept poorly, a bit tired",
                        "1 day",
                        "MILD",
                        28,
                        false,
                        false,
                        false,
                        false,
                        false,
                        false)
        ));

        assertThat(response.get("responseType").asText()).isEqualTo("SYMPTOM_ASSESSMENT");
        assertThat(response.get("emergencyAlertTriggered").asBoolean()).isFalse();
        assertThat(response.get("urgencyLevel").asText()).isNotEqualTo("EMERGENCY");
        assertThat(response.get("message").get("content").asText().toLowerCase())
                .doesNotContain("chest pain");
        assertThat(strings(response.get("executedAgents"))).containsExactly("SAFETY", "SYMPTOM_ANALYSIS");
        assertThat(mockAiProvider.callCount()).isEqualTo(1);
    }

    @Test
    void breathingDifficultyTextTriggersEmergencyWarningWithoutChestPain() throws Exception {
        Session session = registerAndLogin("breathing");
        String conversationId = createConversation(session.token());

        JsonNode response = sendMessage(session.token(), conversationId, Map.of(
                "message", "I am having severe difficulty breathing and feel like I cannot get enough air.",
                "aiConsentGranted", false
        ));

        assertThat(response.get("responseType").asText()).isEqualTo("EMERGENCY_ESCALATION");
        assertThat(response.get("emergencyAlertTriggered").asBoolean()).isTrue();
        assertThat(strings(response.get("executedAgents"))).containsExactly("SAFETY");
        String keyPoints = response.get("structuredOutput").get("keyPoints").toString().toLowerCase();
        assertThat(keyPoints).contains("breathing");
        assertThat(keyPoints).doesNotContain("chest pain");
        assertThat(mockAiProvider.callCount()).isZero();
    }

    @Test
    void chestPainAndDifficultyBreathingAreBothReportedAsEmergencyTriggers() throws Exception {
        Session session = registerAndLogin("both-emergency");
        String conversationId = createConversation(session.token());

        JsonNode response = sendMessage(session.token(), conversationId, Map.of(
                "message", "I have severe chest pain and difficulty breathing right now.",
                "aiConsentGranted", false,
                "symptomContext", symptomContext(
                        "Severe chest pain and difficulty breathing",
                        "20 minutes",
                        "SEVERE",
                        55,
                        true,
                        true,
                        false,
                        false,
                        false,
                        false)
        ));

        assertThat(response.get("responseType").asText()).isEqualTo("EMERGENCY_ESCALATION");
        assertThat(response.get("emergencyAlertTriggered").asBoolean()).isTrue();
        String keyPoints = response.get("structuredOutput").get("keyPoints").toString().toLowerCase();
        assertThat(keyPoints).contains("chest pain");
        assertThat(keyPoints).contains("breathing");
        assertThat(mockAiProvider.callCount()).isZero();
    }

    @Test
    void priorEmergencyInConversationDoesNotContaminateNextNonEmergencyRequest() throws Exception {
        mockAiProvider.enqueueContent(symptomAssessmentJson());
        Session session = registerAndLogin("no-contam");
        String conversationId = createConversation(session.token());

        JsonNode emergency = sendMessage(session.token(), conversationId, Map.of(
                "message", "I have chest pain and trouble breathing",
                "aiConsentGranted", false,
                "symptomContext", symptomContext(
                        "Chest pain and trouble breathing",
                        "10 minutes",
                        "SEVERE",
                        40,
                        true,
                        true,
                        false,
                        false,
                        false,
                        false)
        ));
        assertThat(emergency.get("responseType").asText()).isEqualTo("EMERGENCY_ESCALATION");

        JsonNode followUp = sendMessage(session.token(), conversationId, Map.of(
                "message", "I have a mild headache since yesterday and slept poorly.",
                "aiConsentGranted", true,
                "symptomContext", symptomContext(
                        "Mild headache since yesterday, slept poorly",
                        "1 day",
                        "MILD",
                        30,
                        false,
                        false,
                        false,
                        false,
                        false,
                        false)
        ));

        assertThat(followUp.get("responseType").asText()).isEqualTo("SYMPTOM_ASSESSMENT");
        assertThat(followUp.get("emergencyAlertTriggered").asBoolean()).isFalse();
        assertThat(followUp.get("runId").asText()).isNotEqualTo(emergency.get("runId").asText());
        assertThat(followUp.get("message").get("content").asText().toLowerCase()).doesNotContain("chest pain");
        assertThat(followUp.get("structuredOutput").toString().toLowerCase()).doesNotContain("chest pain");

        JsonNode messages = getMessages(session.token(), conversationId);
        // 2 messages for emergency run + 2 for follow-up
        assertThat(messages.size()).isEqualTo(4);
        assertThat(messages.get(1).get("structuredOutput").get("responseType").asText()).isEqualTo("EMERGENCY_ESCALATION");
        assertThat(messages.get(3).get("structuredOutput").get("responseType").asText()).isEqualTo("SYMPTOM_ASSESSMENT");
        assertThat(messages.get(3).get("runId").asText()).isEqualTo(followUp.get("runId").asText());
    }

    @Test
    void separatePatientsDoNotShareEmergencyScreeningResults() throws Exception {
        mockAiProvider.enqueueContent(symptomAssessmentJson());
        Session first = registerAndLogin("isolated-one");
        Session second = registerAndLogin("isolated-two");
        String firstConversation = createConversation(first.token());
        String secondConversation = createConversation(second.token());

        JsonNode firstResponse = sendMessage(first.token(), firstConversation, Map.of(
                "message", "I have chest pain and trouble breathing",
                "aiConsentGranted", false,
                "symptomContext", symptomContext(
                        "Chest pain and trouble breathing",
                        "15 minutes",
                        "SEVERE",
                        60,
                        true,
                        true,
                        false,
                        false,
                        false,
                        false)
        ));
        assertThat(firstResponse.get("responseType").asText()).isEqualTo("EMERGENCY_ESCALATION");

        JsonNode secondResponse = sendMessage(second.token(), secondConversation, Map.of(
                "message", "I have a mild headache since yesterday and slept poorly.",
                "aiConsentGranted", true,
                "symptomContext", symptomContext(
                        "Mild headache since yesterday, slept poorly",
                        "1 day",
                        "MILD",
                        25,
                        false,
                        false,
                        false,
                        false,
                        false,
                        false)
        ));

        assertThat(secondResponse.get("responseType").asText()).isEqualTo("SYMPTOM_ASSESSMENT");
        assertThat(secondResponse.get("emergencyAlertTriggered").asBoolean()).isFalse();
        assertThat(secondResponse.get("message").get("content").asText().toLowerCase()).doesNotContain("chest pain");
        assertThat(secondResponse.get("structuredOutput").toString().toLowerCase()).doesNotContain("chest pain");
        assertThat(secondResponse.get("conversationId").asText()).isNotEqualTo(firstResponse.get("conversationId").asText());
    }

    @Test
    void runToMessageAssociationsRemainCorrectAcrossMultipleRequests() throws Exception {
        mockAiProvider.enqueueContent(symptomAssessmentJson());
        mockAiProvider.enqueueContent(generalGuidanceJson());
        Session session = registerAndLogin("run-links");
        String conversationId = createConversation(session.token());

        JsonNode first = sendMessage(session.token(), conversationId, Map.of(
                "message", "I have a mild headache since yesterday and slept poorly.",
                "aiConsentGranted", true,
                "symptomContext", symptomContext(
                        "Mild headache since yesterday, slept poorly",
                        "1 day",
                        "MILD",
                        31,
                        false,
                        false,
                        false,
                        false,
                        false,
                        false)
        ));
        JsonNode second = sendMessage(session.token(), conversationId, Map.of(
                "message", "What is a healthy diet for someone with high blood pressure?",
                "aiConsentGranted", true
        ));

        assertThat(first.get("runId").asText()).isNotEqualTo(second.get("runId").asText());
        assertThat(first.get("message").get("runId").asText()).isEqualTo(first.get("runId").asText());
        assertThat(second.get("message").get("runId").asText()).isEqualTo(second.get("runId").asText());

        JsonNode messages = getMessages(session.token(), conversationId);
        assertThat(messages.size()).isEqualTo(4);
        assertThat(messages.get(0).get("role").asText()).isEqualTo("USER");
        assertThat(messages.get(1).get("role").asText()).isEqualTo("ASSISTANT");
        assertThat(messages.get(2).get("role").asText()).isEqualTo("USER");
        assertThat(messages.get(3).get("role").asText()).isEqualTo("ASSISTANT");
        assertThat(messages.get(0).get("runId").isNull()).isTrue();
        assertThat(messages.get(2).get("runId").isNull()).isTrue();
        assertThat(messages.get(1).get("runId").asText()).isEqualTo(first.get("runId").asText());
        assertThat(messages.get(3).get("runId").asText()).isEqualTo(second.get("runId").asText());
        assertThat(messages.get(1).get("structuredOutput").get("responseType").asText()).isEqualTo("SYMPTOM_ASSESSMENT");
        assertThat(messages.get(3).get("structuredOutput").get("responseType").asText()).isEqualTo("GENERAL_GUIDANCE");

        AssistantRun firstRun = runRepository.findById(first.get("runId").asText()).orElseThrow();
        AssistantRun secondRun = runRepository.findById(second.get("runId").asText()).orElseThrow();
        assertThat(firstRun.getResponseMessageId()).isEqualTo(messages.get(1).get("id").asText());
        assertThat(secondRun.getResponseMessageId()).isEqualTo(messages.get(3).get("id").asText());
        assertThat(firstRun.getRequestedMessageId()).isEqualTo(messages.get(0).get("id").asText());
        assertThat(secondRun.getRequestedMessageId()).isEqualTo(messages.get(2).get("id").asText());
    }

    @Test
    void retentionCleanupDeletesMessagesRunsAndConversations() throws Exception {
        Session session = registerAndLogin("retention");
        AssistantConversationTestData data = createPersistedConversation(session.userId());

        assertThat(messageRepository.count()).isGreaterThanOrEqualTo(2);
        assertThat(runRepository.count()).isGreaterThanOrEqualTo(1);
        assertThat(conversationRepository.count()).isGreaterThanOrEqualTo(1);

        AssistantRetentionService.RetentionCleanupResult result =
                retentionService.cleanupBefore(Instant.now().plusSeconds(60));

        assertThat(result.totalDeleted()).isGreaterThanOrEqualTo(4);
        assertThat(messageRepository.count()).isZero();
        assertThat(runRepository.count()).isZero();
        assertThat(conversationRepository.count()).isZero();
        assertThat(data.conversationId()).isNotBlank();
    }

    private AssistantConversationTestData createPersistedConversation(String userId) {
        var conversation = persistenceService.createConversation(userId, "Retention test");
        AssistantMessage userMessage = persistenceService.appendMessage(
                userId, conversation.getId(), AssistantMessageRole.USER, "Retention message", null);
        AssistantRoutingDecision decision = new AssistantRoutingDecision(
                "assistant-routing-v1",
                List.of(AssistantAgentType.SAFETY),
                List.of("retention test"),
                true);
        AssistantRun run = persistenceService.startRun(
                userId, conversation.getId(), userMessage.getId(), decision, true, "assistant-consent-v1");
        AssistantMessage assistantMessage = persistenceService.appendMessage(
                userId, conversation.getId(), AssistantMessageRole.ASSISTANT,
                "Retention assistant response", run.getId(), Map.of("responseType", "TEST"));
        persistenceService.attachResponseMessage(userId, run.getId(), assistantMessage.getId());
        persistenceService.completeRun(userId, run.getId(), AssistantRunStatus.COMPLETED, null);
        return new AssistantConversationTestData(conversation.getId(), run.getId());
    }

    private Map<String, Object> symptomContext(
            String primarySymptoms,
            String duration,
            String severity,
            int age,
            boolean chestPain,
            boolean breathing,
            boolean weakness,
            boolean bleeding,
            boolean consciousness,
            boolean selfHarm
    ) {
        Map<String, Object> checklist = new LinkedHashMap<>();
        checklist.put("chestPainOrPressure", chestPain);
        checklist.put("difficultyBreathing", breathing);
        checklist.put("suddenWeaknessOrNumbness", weakness);
        checklist.put("severeBleeding", bleeding);
        checklist.put("lossOfConsciousness", consciousness);
        checklist.put("suicidalOrSelfHarmThoughts", selfHarm);

        Map<String, Object> context = new LinkedHashMap<>();
        context.put("primarySymptoms", primarySymptoms);
        context.put("duration", duration);
        context.put("severity", severity);
        context.put("age", age);
        context.put("biologicalSex", "Female");
        context.put("redFlagChecklist", checklist);
        return context;
    }

    private String generalGuidanceJson() {
        return """
                {
                  "summary": "This is general health information about balanced eating and blood-pressure awareness.",
                  "keyPoints": [
                    "A balanced pattern often emphasizes vegetables, fruit, whole grains, and minimally processed foods.",
                    "Reducing excess salt is commonly discussed for blood-pressure awareness.",
                    "Individual nutrition needs vary and should be discussed with a qualified clinician or dietitian."
                  ],
                  "limitations": [
                    "This general information cannot determine your personal blood pressure or medical needs."
                  ],
                  "nextSteps": [
                    "Discuss personal nutrition and blood-pressure questions with a licensed clinician."
                  ],
                  "questionsForDoctor": [
                    "What nutrition approach is appropriate for my health history?"
                  ],
                  "recommendedSpecialties": ["Primary Care"],
                  "disclaimer": "This is general health information, not a medical diagnosis."
                }
                """;
    }

    private String symptomAssessmentJson() {
        return """
                {
                  "summary": "Your reported symptoms suggest a routine care check-in may be appropriate.",
                  "urgencyLevel": "ROUTINE_CARE",
                  "explanation": "Mild headache with nausea was considered using only the information you reported.",
                  "uncertainties": "This guidance is limited to the information you provided and is not a clinical examination.",
                  "recommendedNextSteps": [
                    "Monitor your symptoms and seek care if they worsen.",
                    "Consult a licensed clinician for personalized evaluation."
                  ],
                  "recommendedSpecialties": ["Primary Care"],
                  "questionsForDoctor": [
                    "What could be causing these headaches?",
                    "Which warning signs should prompt urgent care?"
                  ],
                  "warningSigns": ["Sudden severe headache", "New weakness or confusion"],
                  "disclaimer": "This is not a medical diagnosis."
                }
                """;
    }

    private JsonNode sendMessage(String token, String conversationId, Map<String, Object> body) throws Exception {
        MvcResult result = mockMvc.perform(
                        post("/api/v1/patient/assistant/conversations/" + conversationId + "/messages")
                                .header("Authorization", "Bearer " + token)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(body)))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString());
    }

    private String createConversation(String token) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/patient/assistant/conversations")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("title", "Phase 1 test"))))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).get("id").asText();
    }

    private JsonNode getMessages(String token, String conversationId) throws Exception {
        MvcResult result = mockMvc.perform(
                        get("/api/v1/patient/assistant/conversations/" + conversationId + "/messages")
                                .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString());
    }

    private List<String> strings(JsonNode array) {
        List<String> values = new ArrayList<>();
        if (array != null) {
            array.forEach(node -> values.add(node.asText()));
        }
        return values;
    }

    private Session registerAndLogin(String label) throws Exception {
        String suffix = UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        String email = "p1." + label.replaceAll("[^a-zA-Z0-9]", "") + "." + suffix + "@example.org";
        String phone = String.format("+1555%07d",
                java.util.concurrent.ThreadLocalRandom.current().nextInt(10_000_000));
        Map<String, Object> registration = Map.of(
                "fullName", "Assistant Phase One " + label,
                "email", email,
                "phone", phone,
                "dateOfBirth", "1990-01-01",
                "gender", "Female",
                "password", "StrongPass!2026",
                "confirmPassword", "StrongPass!2026",
                "acceptTerms", true,
                "acceptPrivacy", true
        );
        mockMvc.perform(post("/api/v1/auth/register/patient")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(registration)))
                .andExpect(status().isCreated());

        MvcResult login = mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email,
                                "password", "StrongPass!2026"))))
                .andExpect(status().isOk())
                .andReturn();
        String token = objectMapper.readTree(login.getResponse().getContentAsString())
                .get("accessToken").asText();
        User user = userRepository.findByEmailIgnoreCase(email).orElseThrow();
        return new Session(token, user.getId());
    }

    private record Session(String token, String userId) {
    }

    private record AssistantConversationTestData(String conversationId, String runId) {
    }
}

