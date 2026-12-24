package com.medibridge.assistant;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.medibridge.assistant.agent.AssistantAgentResult;
import com.medibridge.assistant.agent.AssistantAgentResultStatus;
import com.medibridge.assistant.agent.AssistantAgentType;
import com.medibridge.assistant.agent.AssistantRoutingDecision;
import com.medibridge.assistant.run.AssistantExecutionTracker;
import com.medibridge.assistant.run.AssistantRun;
import com.medibridge.patient.PatientProfile;
import com.medibridge.patient.PatientProfileRepository;
import com.medibridge.report.ExtractedReportValue;
import com.medibridge.report.ExtractedReportValueRepository;
import com.medibridge.report.MedicalReport;
import com.medibridge.report.MedicalReportRepository;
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
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(MockAiProviderConfiguration.class)
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:assistant_workflow_test;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
        "app.assistant.enabled=true",
        "app.assistant.symptom-analysis-agent-enabled=true",
        "app.assistant.general-guidance-agent-enabled=true",
        "app.assistant.report-analysis-agent-enabled=true",
        "app.assistant.knowledge-retrieval-agent-enabled=true",
        "app.assistant.explainability-agent-enabled=true",
        "app.ai.provider=mock",
        "app.ai.model=mock-model",
        "app.ai.api-key=test-key",
        "app.ai.base-url=http://localhost/unused",
        "app.ai.max-requests-per-minute=120"
})
class AssistantWorkflowIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private MockAiProvider mockAiProvider;
    @Autowired private UserRepository userRepository;
    @Autowired private PatientProfileRepository patientProfileRepository;
    @Autowired private MedicalReportRepository medicalReportRepository;
    @Autowired private ExtractedReportValueRepository extractedReportValueRepository;
    @Autowired private AssistantPersistenceService persistenceService;
    @Autowired private AssistantExecutionTracker executionTracker;

    @BeforeEach
    void reset() {
        mockAiProvider.reset();
    }

    @Test
    void educationWorkflowReflectsActualSelectedAgentsWithoutExposingRecommendationOrPrompts() throws Exception {
        mockAiProvider.enqueueContent("""
                {
                  "summary": "Hypertension is persistently elevated blood pressure. Ask your clinician about measurements and lifestyle steps.",
                  "nextSteps": ["Discuss blood pressure checks with your clinician."],
                  "questionsForDoctor": ["What blood pressure target is right for me?"]
                }
                """);
        Session session = registerAndLogin("edu");
        String convId = createConversation(session.token());
        JsonNode response = sendMessage(session.token(), convId, Map.of(
                "message", "What is hypertension and what are simple ways to help prevent it?",
                "aiConsentGranted", true
        ));

        JsonNode workflow = getWorkflow(session.token(), "/runs/" + response.get("runId").asText() + "/workflow");
        assertThat(workflow.get("runId").asText()).isEqualTo(response.get("runId").asText());
        assertThat(workflow.get("conversationId").asText()).isEqualTo(convId);
        assertThat(workflow.get("available").asBoolean()).isTrue();
        assertThat(workflow.get("detailsUnavailable").asBoolean()).isFalse();
        assertThat(workflow.get("routingReasons").size()).isPositive();
        assertThat(workflow.get("agents").size()).isEqualTo(6);
        assertThat(workflow.get("agents").toString()).doesNotContain("RECOMMENDATION");

        JsonNode byName = byName(workflow);
        assertThat(byName.get("SAFETY").get("status").asText()).isEqualTo("COMPLETED");
        assertThat(byName.get("KNOWLEDGE_RETRIEVAL").get("selected").asBoolean()).isTrue();
        assertThat(byName.get("GENERAL_GUIDANCE").get("selected").asBoolean()).isTrue();
        assertThat(byName.get("SYMPTOM_ANALYSIS").get("selected").asBoolean()).isFalse();
        assertThat(byName.get("SYMPTOM_ANALYSIS").get("status").asText()).isEqualTo("SKIPPED");
        assertThat(byName.get("SAFETY").get("durationMs").asLong()).isGreaterThanOrEqualTo(0L);
        assertThat(byName.get("SAFETY").get("routingReason").asText()).isNotBlank();
        assertThat(workflow.toString()).doesNotContain("You are").doesNotContain("system prompt").doesNotContain("test-key");
    }

    @Test
    void symptomWorkflowShowsSafetyFirstAndBlockedStatusForMissingDetails() throws Exception {
        Session session = registerAndLogin("symptom");
        String convId = createConversation(session.token());
        JsonNode response = sendMessage(session.token(), convId, Map.of(
                "message", "I have fever and headache.",
                "aiConsentGranted", false
        ));

        JsonNode workflow = getConversationWorkflow(session.token(), convId);
        assertThat(workflow.get("runId").asText()).isEqualTo(response.get("runId").asText());
        JsonNode byName = byName(workflow);
        assertThat(byName.get("SAFETY").get("status").asText()).isEqualTo("COMPLETED");
        assertThat(byName.get("SAFETY").get("stage").asInt()).isEqualTo(1);
        assertThat(byName.get("SYMPTOM_ANALYSIS").get("selected").asBoolean()).isTrue();
        assertThat(byName.get("SYMPTOM_ANALYSIS").get("status").asText()).isEqualTo("BLOCKED");
        assertThat(byName.get("SYMPTOM_ANALYSIS").get("stage").asInt()).isGreaterThan(1);
        assertThat(byName.get("SYMPTOM_ANALYSIS").get("summary").asText()).isNotBlank();
        assertThat(byName.get("SYMPTOM_ANALYSIS").get("limitations").size()).isPositive();
        assertThat(workflow.get("parallelGroup").isNull()).isTrue();
    }

    @Test
    void combinedSymptomAndReportWorkflowMarksParallelExecutionAndExplainabilityEvidence() throws Exception {
        mockAiProvider.enqueueContent("""
                {
                  "summary": "Your extracted Hemoglobin of 11.2 g/dL is LOW; discuss it alongside your reported fatigue.",
                  "nextSteps": ["Review the low Hemoglobin value with your clinician."],
                  "questionsForDoctor": ["Could low hemoglobin explain my fatigue?"]
                }
                """);
        Session session = registerAndLogin("combined");
        PatientProfile patient = patientProfileRepository.findByUserId(session.userId()).orElseThrow();
        MedicalReport report = seedReport(patient.getId(), "cbc.pdf", "CBC", LocalDate.of(2026, 12, 1));
        seedMetric(report.getId(), "Hemoglobin", "11.2", "g/dL", "13.0-17.0", "LOW", "Below reference range.");

        String convId = createConversation(session.token());
        JsonNode response = sendMessage(session.token(), convId, Map.of(
                "message", "I have fatigue; check my blood report too",
                "aiConsentGranted", true
        ));

        JsonNode workflow = getWorkflow(session.token(), "/runs/" + response.get("runId").asText() + "/workflow");
        assertThat(workflow.get("parallelGroup").asText()).isEqualTo("SYMPTOM_AND_REPORT");
        assertThat(workflow.hasNonNull("totalDurationMs")).isTrue();
        assertThat(workflow.get("totalDurationMs").asLong()).isGreaterThanOrEqualTo(0L);
        JsonNode byName = byName(workflow);
        JsonNode safety = byName.get("SAFETY");
        JsonNode symptom = byName.get("SYMPTOM_ANALYSIS");
        JsonNode reportAgent = byName.get("REPORT_ANALYSIS");
        JsonNode knowledge = byName.get("KNOWLEDGE_RETRIEVAL");

        assertThat(safety.get("status").asText()).isEqualTo("COMPLETED");
        assertThat(safety.get("stage").asInt()).isLessThan(symptom.get("stage").asInt());
        assertThat(symptom.get("stage").asInt()).isEqualTo(reportAgent.get("stage").asInt());
        assertThat(symptom.get("parallelGroup").asText()).isEqualTo("SYMPTOM_AND_REPORT");
        assertThat(reportAgent.get("parallelGroup").asText()).isEqualTo("SYMPTOM_AND_REPORT");
        assertThat(symptom.get("status").asText()).isIn("COMPLETED", "BLOCKED");
        assertThat(reportAgent.get("status").asText()).isIn("COMPLETED", "BLOCKED");
        assertThat(reportAgent.get("summary").asText()).isNotBlank();
        assertThat(knowledge.get("stage").asInt()).isGreaterThan(symptom.get("stage").asInt());
        assertThat(workflow.toString()).doesNotContain("11.2").doesNotContain("RECOMMENDATION");
    }

    @Test
    void emergencyEscalationWorkflowShowsOnlySafetyAgent() throws Exception {
        Session session = registerAndLogin("emergency");
        String convId = createConversation(session.token());
        JsonNode response = sendMessage(session.token(), convId, Map.of(
                "message", "I have severe chest pain and difficulty breathing right now",
                "aiConsentGranted", true
        ));

        assertThat(response.get("responseType").asText()).isEqualTo("EMERGENCY_ESCALATION");
        JsonNode workflow = getWorkflow(session.token(), "/runs/" + response.get("runId").asText() + "/workflow");
        assertThat(workflow.get("emergencyEscalation").asBoolean()).isTrue();
        JsonNode byName = byName(workflow);
        assertThat(byName.get("SAFETY").get("selected").asBoolean()).isTrue();
        assertThat(byName.get("SAFETY").get("status").asText()).isEqualTo("COMPLETED");
        for (String agent : new String[]{"SYMPTOM_ANALYSIS", "REPORT_ANALYSIS", "KNOWLEDGE_RETRIEVAL",
                "EXPLAINABILITY", "GENERAL_GUIDANCE"}) {
            assertThat(byName.get(agent).get("selected").asBoolean()).isFalse();
        }
        assertThat(mockAiProvider.callCount()).isZero();
    }

    @Test
    void consecutiveMessagesAndConversationSwitchResolveTheCorrectRun() throws Exception {
        Session session = registerAndLogin("consecutive");
        String convId = createConversation(session.token());
        JsonNode first = sendMessage(session.token(), convId, Map.of(
                "message", "Hello",
                "aiConsentGranted", false
        ));
        JsonNode firstWorkflow = getConversationWorkflow(session.token(), convId);
        assertThat(firstWorkflow.get("runId").asText()).isEqualTo(first.get("runId").asText());

        JsonNode second = sendMessage(session.token(), convId, Map.of(
                "message", "I have fever and headache.",
                "aiConsentGranted", false
        ));
        JsonNode latestWorkflow = getConversationWorkflow(session.token(), convId);
        assertThat(second.get("runId").asText()).isNotEqualTo(first.get("runId").asText());
        assertThat(latestWorkflow.get("runId").asText()).isEqualTo(second.get("runId").asText());
        assertThat(byName(latestWorkflow).get("SYMPTOM_ANALYSIS").get("selected").asBoolean()).isTrue();
        assertThat(byName(latestWorkflow).get("SYMPTOM_ANALYSIS").get("status").asText()).isEqualTo("BLOCKED");

        JsonNode firstRunWorkflow = getWorkflow(session.token(), "/runs/" + first.get("runId").asText() + "/workflow");
        assertThat(byName(firstRunWorkflow).get("SYMPTOM_ANALYSIS").get("selected").asBoolean()).isFalse();
    }

    @Test
    void workflowEndpointsRespectPatientIsolationAndEmptyConversations() throws Exception {
        Session owner = registerAndLogin("wf-owner");
        Session other = registerAndLogin("wf-other");
        String convId = createConversation(owner.token());

        JsonNode empty = getConversationWorkflow(owner.token(), convId);
        assertThat(empty.get("available").asBoolean()).isFalse();
        assertThat(empty.get("agents").size()).isZero();

        JsonNode response = sendMessage(owner.token(), convId, Map.of(
                "message", "Hello",
                "aiConsentGranted", false
        ));
        String runId = response.get("runId").asText();

        mockMvc.perform(get("/api/v1/patient/assistant/runs/" + runId + "/workflow")
                        .header("Authorization", "Bearer " + other.token()))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/patient/assistant/conversations/" + convId + "/workflow")
                        .header("Authorization", "Bearer " + other.token()))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/patient/assistant/runs/" + runId + "/workflow"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void sseWorkflowStreamEmitsSnapshotsAndEnforcesIsolation() throws Exception {
        Session owner = registerAndLogin("sse-owner");
        Session other = registerAndLogin("sse-other");
        String convId = createConversation(owner.token());
        sendMessage(owner.token(), convId, Map.of("message", "Hello", "aiConsentGranted", false));

        mockMvc.perform(get("/api/v1/patient/assistant/conversations/" + convId + "/workflow/stream")
                        .header("Authorization", "Bearer " + other.token()))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/patient/assistant/conversations/" + convId + "/workflow/stream"))
                .andExpect(status().isUnauthorized());

        MvcResult asyncResult = mockMvc.perform(get("/api/v1/patient/assistant/conversations/" + convId + "/workflow/stream")
                        .header("Authorization", "Bearer " + owner.token()))
                .andExpect(status().isOk())
                .andExpect(request().asyncStarted())
                .andReturn();
        assertThat(asyncResult.getResponse().getContentType()).contains(MediaType.TEXT_EVENT_STREAM_VALUE);

        List<String> notifiedRuns = new CopyOnWriteArrayList<>();
        try (AutoCloseable ignored = executionTracker.subscribe(convId, notifiedRuns::add)) {
            executionTracker.start("run-live-sse", convId,
                    List.of(AssistantAgentType.SAFETY, AssistantAgentType.GENERAL_GUIDANCE), Instant.now());
            executionTracker.markRunning("run-live-sse", AssistantAgentType.SAFETY, 1, null);
            executionTracker.markRunCancelled("run-live-sse");
        }
        assertThat(notifiedRuns).contains("run-live-sse");
    }

    @Test
    void cancelRunMarksRunningAndPendingAgentsCancelledWhilePreservingCompletedAgents() throws Exception {
        Session owner = registerAndLogin("cancel-owner");
        Session other = registerAndLogin("cancel-other");
        String convId = createConversation(owner.token());

        AssistantRoutingDecision decision = new AssistantRoutingDecision(
                "v1",
                List.of(AssistantAgentType.SAFETY, AssistantAgentType.SYMPTOM_ANALYSIS, AssistantAgentType.KNOWLEDGE_RETRIEVAL),
                List.of("Safety screening first.", "Symptom review selected."),
                true
        );
        AssistantRun run = persistenceService.startRun(owner.userId(), convId, null, decision, false, "v1");
        executionTracker.start(run.getId(), convId, decision.selectedAgents(), run.getStartedAt());
        executionTracker.markRunning(run.getId(), AssistantAgentType.SAFETY, 1, null);
        executionTracker.markFinished(run.getId(), new AssistantAgentResult(
                AssistantAgentType.SAFETY,
                AssistantAgentResultStatus.SUCCEEDED,
                "Local safety check completed.",
                Map.of(),
                List.of(),
                List.of(),
                3L,
                null
        ));
        executionTracker.markRunning(run.getId(), AssistantAgentType.SYMPTOM_ANALYSIS, 2, null);

        mockMvc.perform(post("/api/v1/patient/assistant/runs/" + run.getId() + "/cancel")
                        .header("Authorization", "Bearer " + other.token()))
                .andExpect(status().isNotFound());

        MvcResult cancelledResult = mockMvc.perform(post("/api/v1/patient/assistant/conversations/" + convId + "/runs/cancel")
                        .header("Authorization", "Bearer " + owner.token()))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode workflow = objectMapper.readTree(cancelledResult.getResponse().getContentAsString());
        assertThat(workflow.get("runStatus").asText()).isEqualTo("CANCELLED");
        JsonNode byName = byName(workflow);
        assertThat(byName.get("SAFETY").get("status").asText()).isEqualTo("COMPLETED");
        assertThat(byName.get("SYMPTOM_ANALYSIS").get("status").asText()).isEqualTo("CANCELLED");
        assertThat(byName.get("KNOWLEDGE_RETRIEVAL").get("status").asText()).isEqualTo("CANCELLED");
    }

    @Test
    void deleteConversationRemovesOwnedConversationAndEnforcesIsolation() throws Exception {
        Session owner = registerAndLogin("del-owner");
        Session other = registerAndLogin("del-other");
        String convId = createConversation(owner.token());
        sendMessage(owner.token(), convId, Map.of("message", "Hello", "aiConsentGranted", false));

        mockMvc.perform(delete("/api/v1/patient/assistant/conversations/" + convId)
                        .header("Authorization", "Bearer " + other.token()))
                .andExpect(status().isNotFound());

        mockMvc.perform(delete("/api/v1/patient/assistant/conversations/" + convId)
                        .header("Authorization", "Bearer " + owner.token()))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/v1/patient/assistant/conversations/" + convId + "/messages")
                        .header("Authorization", "Bearer " + owner.token()))
                .andExpect(status().isNotFound());
    }

    private JsonNode byName(JsonNode workflow) {
        JsonNode map = objectMapper.createObjectNode();
        for (JsonNode agent : workflow.get("agents")) {
            ((com.fasterxml.jackson.databind.node.ObjectNode) map).set(agent.get("agent").asText(), agent);
        }
        return map;
    }

    private JsonNode getWorkflow(String token, String path) throws Exception {
        return getJson(token, "/api/v1/patient/assistant" + path);
    }

    private JsonNode getConversationWorkflow(String token, String conversationId) throws Exception {
        return getWorkflow(token, "/conversations/" + conversationId + "/workflow");
    }

    private JsonNode getJson(String token, String url) throws Exception {
        MvcResult result = mockMvc.perform(get(url).header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString());
    }

    private JsonNode sendMessage(String token, String conversationId, Map<String, Object> body) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/patient/assistant/conversations/" + conversationId + "/messages")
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
                        .content("{\"title\":\"New health chat\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).get("id").asText();
    }

    private Session registerAndLogin(String label) throws Exception {
        String suffix = UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        String email = "wf." + label.replaceAll("[^a-zA-Z0-9]", "") + "." + suffix + "@example.org";
        String phone = String.format("+1788%07d", java.util.concurrent.ThreadLocalRandom.current().nextInt(10_000_000));
        mockMvc.perform(post("/api/v1/auth/register/patient")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "fullName", "Workflow Tester " + label,
                                "email", email,
                                "phone", phone,
                                "dateOfBirth", "1992-05-10",
                                "gender", "Female",
                                "password", "StrongPass!2026",
                                "confirmPassword", "StrongPass!2026",
                                "acceptTerms", true,
                                "acceptPrivacy", true
                        ))))
                .andExpect(status().isCreated());
        MvcResult login = mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email,
                                "password", "StrongPass!2026"
                        ))))
                .andExpect(status().isOk())
                .andReturn();
        String token = objectMapper.readTree(login.getResponse().getContentAsString()).get("accessToken").asText();
        User user = userRepository.findByEmailIgnoreCase(email).orElseThrow();
        return new Session(token, user.getId());
    }

    private MedicalReport seedReport(String patientId, String fileName, String type, LocalDate date) {
        MedicalReport report = new MedicalReport();
        report.setPatientId(patientId);
        report.setFileName(fileName);
        report.setStoragePath("test-storage/" + fileName);
        report.setFileSizeBytes(1234);
        report.setReportType(type);
        report.setLabOrFacilityName("Metro Diagnostics");
        report.setReportDate(date);
        report.setAnalysisStatus("COMPLETED");
        report.setSummary("Extracted report values from test document.");
        report.setDisclaimer("Informational only, not a diagnosis.");
        report.setFindingsJson("[]");
        report.setUnclearDataWarningsJson("[]");
        report.setRecommendedQuestionsJson("[\"What do these values mean for me?\"]");
        return medicalReportRepository.save(report);
    }

    private void seedMetric(String reportId, String name, String value, String unit, String range, String flag, String note) {
        ExtractedReportValue v = new ExtractedReportValue();
        v.setReportId(reportId);
        v.setParameterName(name);
        v.setMetricValue(value);
        v.setUnit(unit);
        v.setReferenceRange(range);
        v.setFlag(flag);
        v.setPlainLanguageNote(note);
        extractedReportValueRepository.save(v);
    }

    @Test
    void consecutiveMessagesPreserveChronologicalUserBeforeAssistantOrder() throws Exception {
        Session session = registerAndLogin("ordering");
        String convId = createConversation(session.token());

        sendMessage(session.token(), convId, Map.of("message", "Hello first message", "aiConsentGranted", false));
        sendMessage(session.token(), convId, Map.of("message", "I have mild headache", "aiConsentGranted", false));
        // Simulate regeneration of the second message.
        sendMessage(session.token(), convId, Map.of("message", "I have mild headache", "aiConsentGranted", false));

        MvcResult messagesResult = mockMvc.perform(get("/api/v1/patient/assistant/conversations/" + convId + "/messages")
                        .header("Authorization", "Bearer " + session.token()))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode list = objectMapper.readTree(messagesResult.getResponse().getContentAsString());
        assertThat(list.size()).isEqualTo(6);
        assertThat(list.get(0).get("role").asText()).isEqualTo("USER");
        assertThat(list.get(1).get("role").asText()).isEqualTo("ASSISTANT");
        assertThat(list.get(2).get("role").asText()).isEqualTo("USER");
        assertThat(list.get(3).get("role").asText()).isEqualTo("ASSISTANT");
        assertThat(list.get(4).get("role").asText()).isEqualTo("USER");
        assertThat(list.get(5).get("role").asText()).isEqualTo("ASSISTANT");
    }

    @Test
    void workflowDurationUsesWallClockSpanAndDoesNotMarkCancelledSelectionAsParallel() throws Exception {
        Session owner = registerAndLogin("duration-parallel");
        String convId = createConversation(owner.token());

        AssistantRoutingDecision decision = new AssistantRoutingDecision(
                "v1",
                List.of(AssistantAgentType.SAFETY, AssistantAgentType.SYMPTOM_ANALYSIS,
                        AssistantAgentType.REPORT_ANALYSIS, AssistantAgentType.EXPLAINABILITY),
                List.of("Safety screening first.", "Symptom review selected.", "Report review selected."),
                true
        );
        Instant start = Instant.now().minusMillis(150);
        AssistantRun run = persistenceService.startRun(owner.userId(), convId, null, decision, true, "v1");
        executionTracker.start(run.getId(), convId, decision.selectedAgents(), start);
        executionTracker.markRunning(run.getId(), AssistantAgentType.SAFETY, 1, null);
        executionTracker.markFinished(run.getId(), new AssistantAgentResult(
                AssistantAgentType.SAFETY,
                AssistantAgentResultStatus.SUCCEEDED,
                "Safety check completed.",
                Map.of(),
                List.of(),
                List.of(),
                12L,
                null
        ));
        // Cancel before SYMPTOM_ANALYSIS and REPORT_ANALYSIS actually start concurrently.
        mockMvc.perform(post("/api/v1/patient/assistant/runs/" + run.getId() + "/cancel")
                        .header("Authorization", "Bearer " + owner.token()))
                .andExpect(status().isOk());

        JsonNode workflow = getWorkflow(owner.token(), "/runs/" + run.getId() + "/workflow");
        assertThat(workflow.get("parallelGroup").isNull()).isTrue();
        assertThat(workflow.get("totalDurationMs").asLong()).isGreaterThanOrEqualTo(100L);
        JsonNode byName = byName(workflow);
        assertThat(byName.get("SYMPTOM_ANALYSIS").get("parallelGroup").isNull()).isTrue();
        assertThat(byName.get("REPORT_ANALYSIS").get("parallelGroup").isNull()).isTrue();
        assertThat(byName.get("SYMPTOM_ANALYSIS").get("status").asText()).isEqualTo("CANCELLED");
        assertThat(byName.get("REPORT_ANALYSIS").get("status").asText()).isEqualTo("CANCELLED");
    }

    private record Session(String token, String userId) {}
}
