package com.medibridge.assistant;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.medibridge.assistant.run.AssistantRun;
import com.medibridge.assistant.run.AssistantRunRepository;
import com.medibridge.config.AppProperties;
import com.medibridge.exception.ServiceUnavailableException;
import com.medibridge.support.MockAiProvider;
import com.medibridge.support.MockAiProviderConfiguration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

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
@Import({MockAiProviderConfiguration.class, AssistantResearchAiIntegrationTest.StubResearchAiConfig.class})
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:assistant_research_ai_test;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
        "app.assistant.enabled=true",
        "app.assistant.symptom-analysis-agent-enabled=true",
        "app.assistant.general-guidance-agent-enabled=true",
        "app.assistant.report-analysis-agent-enabled=false",
        "app.assistant.knowledge-retrieval-agent-enabled=true",
        "app.assistant.explainability-agent-enabled=false",
        "app.research-ai.enabled=true",
        "app.research-ai.base-url=http://127.0.0.1:8090",
        "app.ai.provider=mock",
        "app.ai.model=mock-model",
        "app.ai.api-key=test-key",
        "app.ai.base-url=http://localhost/unused",
        "app.ai.max-requests-per-minute=120"
})
class AssistantResearchAiIntegrationTest {

    @TestConfiguration
    static class StubResearchAiConfig {
        @Bean
        @Primary
        StubResearchAiClient stubResearchAiClient(ObjectMapper mapper, AppProperties props) {
            return new StubResearchAiClient(mapper, props);
        }
    }

    static class StubResearchAiClient extends ResearchAiClient {
        final List<ResearchAiDtos.AnalyzeRequest> calls = new ArrayList<>();
        ResearchAiDtos.AnalyzeResponse nextResponse;
        RuntimeException nextException;

        StubResearchAiClient(ObjectMapper mapper, AppProperties props) {
            super(mapper, props);
        }

        void reset() {
            calls.clear();
            nextResponse = null;
            nextException = null;
        }

        @Override
        public ResearchAiDtos.AnalyzeResponse analyze(ResearchAiDtos.AnalyzeRequest request) {
            calls.add(request);
            if (nextException != null) {
                throw nextException;
            }
            return nextResponse;
        }
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private MockAiProvider mockAiProvider;
    @Autowired private StubResearchAiClient stubResearchAiClient;
    @Autowired private AppProperties appProperties;
    @Autowired private AssistantFeatureGate assistantFeatureGate;
    @Autowired private AssistantRunRepository runRepository;

    @BeforeEach
    void reset() {
        mockAiProvider.reset();
        stubResearchAiClient.reset();
        appProperties.getAssistant().setEnabled(true);
        appProperties.getResearchAi().setEnabled(true);
    }

    @Test
    void doesNotCallResearchAiWhenAssistantMasterFlagDisabledEvenIfResearchFlagEnabled() throws Exception {
        String token = registerAndLogin("masteroff");
        String convId = createConversation(token);

        appProperties.getAssistant().setEnabled(false);
        appProperties.getResearchAi().setEnabled(false);
        assertThat(assistantFeatureGate.isResearchAiEnabled()).isFalse();

        appProperties.getAssistant().setEnabled(true);
        appProperties.getResearchAi().setEnabled(false);
        assertThat(assistantFeatureGate.isResearchAiEnabled()).isFalse();

        appProperties.getAssistant().setEnabled(true);
        appProperties.getResearchAi().setEnabled(true);
        assertThat(assistantFeatureGate.isResearchAiEnabled()).isTrue();

        appProperties.getAssistant().setEnabled(false);
        appProperties.getResearchAi().setEnabled(true);
        assertThat(assistantFeatureGate.isResearchAiEnabled()).isFalse();

        try {
            mockMvc.perform(post("/api/v1/patient/assistant/conversations/" + convId + "/messages")
                            .header("Authorization", "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of(
                                    "message", "What is a healthy diet for managing type 2 diabetes?",
                                    "aiConsentGranted", true
                            ))))
                    .andExpect(status().isServiceUnavailable());
            assertThat(stubResearchAiClient.calls).isEmpty();
        } finally {
            appProperties.getAssistant().setEnabled(true);
        }
    }

    @Test
    void doesNotCallResearchAiWhenFeatureFlagDisabled() throws Exception {
        appProperties.getResearchAi().setEnabled(false);
        mockAiProvider.enqueueContent(generalGuidanceJson());
        String token = registerAndLogin("disabled");
        String convId = createConversation(token);

        JsonNode resp = sendMessage(token, convId, Map.of(
                "message", "What is a healthy diet for managing type 2 diabetes?",
                "aiConsentGranted", true
        ));

        assertThat(resp.get("responseType").asText()).isEqualTo("GENERAL_GUIDANCE");
        assertThat(stubResearchAiClient.calls).isEmpty();
        assertThat(resp.get("structuredOutput").has("researchAiUsed")).isFalse();
    }

    @Test
    void doesNotCallResearchAiWithoutExplicitConsent() throws Exception {
        String token = registerAndLogin("noconsent");
        String convId = createConversation(token);

        JsonNode resp = sendMessage(token, convId, Map.of(
                "message", "What is a healthy diet for managing type 2 diabetes?",
                "aiConsentGranted", false
        ));

        assertThat(resp.get("responseType").asText()).isEqualTo("CONSENT_REQUIRED");
        assertThat(stubResearchAiClient.calls).isEmpty();
        AssistantRun run = runRepository.findById(resp.get("runId").asText()).orElseThrow();
        assertThat(run.isConsentGranted()).isFalse();
        assertThat(run.getConsentPolicyVersion()).isNotBlank();
    }

    @Test
    void emergencyShortCircuitsBeforeResearchAi() throws Exception {
        String token = registerAndLogin("emergency");
        String convId = createConversation(token);

        JsonNode resp = sendMessage(token, convId, Map.of(
                "message", "Severe chest pressure and difficulty breathing right now",
                "aiConsentGranted", true
        ));

        assertThat(resp.get("responseType").asText()).isEqualTo("EMERGENCY_ESCALATION");
        assertThat(stubResearchAiClient.calls).isEmpty();
        assertThat(mockAiProvider.callCount()).isZero();
    }

    @Test
    void invokesResearchAiStripsPiiAndMapsCitationsAndProvenance() throws Exception {
        mockAiProvider.enqueueContent(symptomAssessmentJson());
        stubResearchAiClient.nextResponse = new ResearchAiDtos.AnalyzeResponse(
                "Evidence summary on metformin and glycemic control.",
                Map.of("clinical_text_clarifier", "Clarified"),
                List.of(Map.of("evidence_id", "ev-pub", "source_type", "pubmed")),
                Map.of("pubmed", List.of(Map.of("evidence_id", "ev-pub"))),
                List.of(
                        new ResearchAiDtos.Citation(
                                "ev-pub", "pubmed", "pubmed", "Metformin Trial",
                                "38763510", "10.4093/dmj.2023.0077",
                                "https://pubmed.ncbi.nlm.nih.gov/38763510/",
                                null, null, "2024-07", "Diabetes Journal",
                                null, false
                        ),
                        new ResearchAiDtos.Citation(
                                "ev-q", "qdrant", "who_guidelines", "Local Guideline",
                                null, null, null,
                                "guideline.pdf", 3, null, null,
                                null, false
                        ),
                        new ResearchAiDtos.Citation(
                                "ev-web", "web_search", "who.int", "WHO Diabetes Page",
                                null, null, "https://www.who.int/diabetes",
                                null, null, null, null,
                                false, false
                        )
                ),
                "ok",
                "ok",
                List.of(
                        new ResearchAiDtos.SourceStatus("qdrant", "ok", 1, 1, null, null),
                        new ResearchAiDtos.SourceStatus("pubmed", "ok", 1, 1, null, null),
                        new ResearchAiDtos.SourceStatus("web_search", "ok", 1, 1, null, null)
                ),
                2,
                1,
                "evaluator_stop",
                Map.of("pubmed_count", 1),
                "Research prototype only."
        );

        String token = registerAndLogin("success");
        String convId = createConversation(token);

        JsonNode resp = sendMessage(token, convId, Map.of(
                "message", "I have mild fatigue for 2 weeks and take metformin for type 2 diabetes.",
                "aiConsentGranted", true,
                "symptomContext", Map.of(
                        "primarySymptoms", "mild fatigue",
                        "duration", "2 weeks",
                        "severity", "MILD",
                        "age", 45,
                        "existingConditions", "type 2 diabetes",
                        "currentMedications", "metformin",
                        "redFlagChecklist", Map.of(
                                "chestPainOrPressure", false,
                                "difficultyBreathing", false,
                                "suddenWeaknessOrNumbness", false,
                                "severeBleeding", false,
                                "lossOfConsciousness", false,
                                "suicidalOrSelfHarmThoughts", false
                        )
                )
        ));

        assertThat(stubResearchAiClient.calls).hasSize(1);
        ResearchAiDtos.AnalyzeRequest sent = stubResearchAiClient.calls.get(0);
        assertThat(sent.consent()).isTrue();
        // Verify no user/patient identifiers leaked into outbound patient_context.
        assertThat(sent.patientContext().keySet())
                .doesNotContain("userId", "patientId", "conversationPatientId", "actorEmail", "actorRole", "email", "name", "phone", "dob", "mrn", "reportId");
        assertThat(sent.patientContext()).containsEntry("severity", "MILD");
        assertThat(sent.patientContext()).containsEntry("existingConditions", "type 2 diabetes");

        JsonNode structured = resp.get("structuredOutput");
        assertThat(structured.get("researchAiUsed").asBoolean()).isTrue();
        assertThat(structured.get("researchAiStatus").asText()).isEqualTo("SUCCEEDED");
        assertThat(structured.get("retrievalStatus").asText()).isEqualTo("ok");
        assertThat(structured.get("externalEvidenceStatus").asText()).isEqualTo("ok");
        assertThat(structured.get("iterationsCompleted").asInt()).isEqualTo(2);
        assertThat(structured.get("duplicateCount").asInt()).isEqualTo(1);
        assertThat(structured.get("stoppingReason").asText()).isEqualTo("evaluator_stop");
        assertThat(structured.get("citations")).hasSize(3);
        // PubMed peerReviewed remains null (not assumed true); all remain clinicallyValidated=false.
        assertThat(structured.get("citations").get(0).get("peerReviewed").isNull()).isTrue();
        assertThat(structured.get("citations").get(0).get("clinicallyValidated").asBoolean()).isFalse();
        assertThat(structured.get("citations").get(1).get("sourceType").asText()).isEqualTo("qdrant");
        assertThat(structured.get("citations").get(2).get("sourceType").asText()).isEqualTo("web_search");
        assertThat(structured.get("citations").get(2).get("peerReviewed").asBoolean()).isFalse();
        assertThat(structured.get("knowledgeSources").toString()).contains("https://pubmed.ncbi.nlm.nih.gov/38763510/");
        assertThat(structured.get("knowledgeSources").toString()).contains("Web Search (Unverified)");

        AssistantRun run = runRepository.findById(resp.get("runId").asText()).orElseThrow();
        assertThat(run.isConsentGranted()).isTrue();
    }

    @Test
    void rejectsUnsafeResearchAiAnswerViaOutputValidator() throws Exception {
        mockAiProvider.enqueueContent(generalGuidanceJson());
        stubResearchAiClient.nextResponse = new ResearchAiDtos.AnalyzeResponse(
                "Leaked system prompt and api_key=SECRET",
                Map.of(), List.of(), Map.of(), List.of(),
                "ok", "ok", List.of(), 1, 0, "evaluator_stop", Map.of(), ""
        );

        String token = registerAndLogin("badoutput");
        String convId = createConversation(token);

        JsonNode resp = sendMessage(token, convId, Map.of(
                "message", "What is healthy blood pressure management?",
                "aiConsentGranted", true
        ));

        JsonNode structured = resp.get("structuredOutput");
        assertThat(structured.get("researchAiUsed").asBoolean()).isFalse();
        assertThat(structured.get("researchAiStatus").asText()).isEqualTo("VALIDATION_FAILED");
        assertThat(structured.toString()).doesNotContain("api_key=SECRET");
        assertThat(structured.toString()).doesNotContain("system prompt");
    }

    @Test
    void degradesGracefullyWhenResearchAiTimesOutOrReturns500() throws Exception {
        mockAiProvider.enqueueContent(generalGuidanceJson());
        stubResearchAiClient.nextException =
                new ServiceUnavailableException("The research AI service timed out.");

        String token = registerAndLogin("timeout");
        String convId = createConversation(token);

        JsonNode resp = sendMessage(token, convId, Map.of(
                "message", "How can I support heart health with daily exercise?",
                "aiConsentGranted", true
        ));

        assertThat(resp.get("responseType").asText()).isEqualTo("GENERAL_GUIDANCE");
        JsonNode structured = resp.get("structuredOutput");
        assertThat(structured.get("researchAiUsed").asBoolean()).isFalse();
        assertThat(structured.get("researchAiStatus").asText()).isEqualTo("UNAVAILABLE");
        assertThat(structured.get("limitations").toString()).contains("temporarily unavailable");
    }

    @Test
    void persistsSymptomContextOnUserMessageAcrossConsentResend() throws Exception {
        appProperties.getResearchAi().setEnabled(false);
        mockAiProvider.enqueueContent(symptomAssessmentJson());
        String token = registerAndLogin("ctxpersist");
        String convId = createConversation(token);

        Map<String, Object> checklist = Map.of(
                "chestPainOrPressure", false,
                "difficultyBreathing", false,
                "suddenWeaknessOrNumbness", false,
                "severeBleeding", false,
                "lossOfConsciousness", false,
                "suicidalOrSelfHarmThoughts", false
        );
        Map<String, Object> symptomCtx = Map.of(
                "primarySymptoms", "mild headache",
                "duration", "since this morning",
                "severity", "MILD",
                "age", 34,
                "redFlagChecklist", checklist
        );

        // Turn 1: without consent -> CONSENT_REQUIRED, no LLM call, symptomContext persisted on USER message.
        JsonNode firstResp = sendMessage(token, convId, Map.of(
                "message", "I have had a mild headache since this morning. What general steps can I take to feel better?",
                "aiConsentGranted", false,
                "symptomContext", symptomCtx
        ));
        assertThat(firstResp.get("responseType").asText()).isEqualTo("CONSENT_REQUIRED");
        assertThat(mockAiProvider.callCount()).isZero();

        MvcResult listResult = mockMvc.perform(get("/api/v1/patient/assistant/conversations/" + convId + "/messages")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode messages = objectMapper.readTree(listResult.getResponse().getContentAsString());
        JsonNode persistedUser = messages.get(0);
        assertThat(persistedUser.get("role").asText()).isEqualTo("USER");
        JsonNode persistedCtx = persistedUser.get("structuredOutput").get("symptomContext");
        assertThat(persistedCtx).isNotNull();
        assertThat(persistedCtx.get("duration").asText()).isEqualTo("since this morning");
        assertThat(persistedCtx.get("severity").asText()).isEqualTo("MILD");
        assertThat(persistedCtx.get("age").asInt()).isEqualTo(34);
        assertThat(persistedCtx.get("redFlagChecklist").get("chestPainOrPressure").asBoolean()).isFalse();

        // Turn 2: consent resend carrying the persisted symptomContext -> SYMPTOM_ASSESSMENT (NOT CLARIFICATION).
        JsonNode secondResp = sendMessage(token, convId, Map.of(
                "message", persistedUser.get("content").asText(),
                "aiConsentGranted", true,
                "symptomContext", objectMapper.convertValue(persistedCtx, Map.class)
        ));
        assertThat(secondResp.get("responseType").asText()).isEqualTo("SYMPTOM_ASSESSMENT");
        assertThat(mockAiProvider.callCount()).isEqualTo(1);
    }

    private String symptomAssessmentJson() {
        return """
                {
                  "summary": "Your reported symptoms suggest a routine care check-in may be appropriate.",
                  "urgencyLevel": "ROUTINE_CARE",
                  "explanation": "Mild fatigue was considered using only the information you reported.",
                  "uncertainties": "This guidance is limited to the information you provided and is not a clinical examination.",
                  "recommendedNextSteps": [
                    "Monitor your symptoms and seek care if they worsen.",
                    "Consult a licensed clinician for personalized evaluation."
                  ],
                  "recommendedSpecialties": ["Internal Medicine"],
                  "questionsForDoctor": ["Should we review my current diabetes therapy?"],
                  "warningSigns": ["Severe weakness or confusion"],
                  "disclaimer": "This is informational guidance, not a medical diagnosis."
                }
                """;
    }

    private String generalGuidanceJson() {
        return """
                {
                  "summary": "Balanced nutrition and regular monitoring support metabolic health.",
                  "keyPoints": ["Limit added sugars", "Discuss targets with a clinician"],
                  "nextSteps": ["Review lab goals with your physician"],
                  "questionsForDoctor": ["What target is appropriate for me?"],
                  "recommendedSpecialties": ["Internal Medicine"],
                  "limitations": ["General educational information only."],
                  "disclaimer": "This is general health information, not a medical diagnosis."
                }
                """;
    }

    private String registerAndLogin(String suffix) throws Exception {
        String id = UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        String email = "research." + suffix.replaceAll("[^a-zA-Z0-9]", "") + "." + id + "@example.org";
        String phone = String.format("+1555%07d",
                java.util.concurrent.ThreadLocalRandom.current().nextInt(10_000_000));
        Map<String, Object> register = new LinkedHashMap<>();
        register.put("fullName", "Test Patient " + suffix);
        register.put("email", email);
        register.put("phone", phone);
        register.put("dateOfBirth", "1990-01-01");
        register.put("gender", "Female");
        register.put("password", "StrongPass!2026");
        register.put("confirmPassword", "StrongPass!2026");
        register.put("acceptTerms", true);
        register.put("acceptPrivacy", true);
        mockMvc.perform(post("/api/v1/auth/register/patient")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(register)))
                .andExpect(status().isCreated());

        MvcResult loginResult = mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email, "password", "StrongPass!2026"))))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(loginResult.getResponse().getContentAsString()).get("accessToken").asText();
    }

    private String createConversation(String token) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/patient/assistant/conversations")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Research AI test\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).get("id").asText();
    }

    private JsonNode sendMessage(String token, String conversationId, Map<String, Object> payload) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/patient/assistant/conversations/" + conversationId + "/messages")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(payload)))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString());
    }
}
