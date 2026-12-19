package com.medibridge.assistant;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.medibridge.assistant.agent.AssistantAgentRequest;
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
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(MockAiProviderConfiguration.class)
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:assistant_phase2_test;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
        "app.assistant.enabled=true",
        "app.assistant.symptom-analysis-agent-enabled=true",
        "app.assistant.general-guidance-agent-enabled=true",
        "app.assistant.report-analysis-agent-enabled=true",
        "app.assistant.knowledge-retrieval-agent-enabled=true",
        "app.assistant.explainability-agent-enabled=true",
        "app.assistant.recommendation-agent-enabled=false",
        "app.assistant.long-term-memory-enabled=false",
        "app.ai.provider=mock",
        "app.ai.model=mock-model",
        "app.ai.api-key=test-key",
        "app.ai.base-url=http://localhost/unused",
        "app.ai.max-requests-per-minute=120"
})
class AssistantPhase2IntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private MockAiProvider mockAiProvider;
    @Autowired private UserRepository userRepository;
    @Autowired private PatientProfileRepository patientProfileRepository;
    @Autowired private MedicalReportRepository medicalReportRepository;
    @Autowired private ExtractedReportValueRepository extractedReportValueRepository;
    @Autowired private AssistantPersistenceService persistenceService;

    @BeforeEach
    void reset() {
        mockAiProvider.reset();
    }

    @Test
    void reportAnalysisUsesPatientOwnedExtractedReportWithoutFabrication() throws Exception {
        Session session = registerAndLogin("report");
        PatientProfile patient = patientProfileRepository.findByUserId(session.userId()).orElseThrow();
        MedicalReport report = seedReport(patient.getId(), "cbc-report.pdf", "CBC");
        seedMetric(report.getId(), "Hemoglobin", "11.2", "g/dL", "13.0-17.0", "LOW", "Below reference range.");

        String conversationId = createConversation(session.token());
        JsonNode response = sendMessage(session.token(), conversationId, Map.of(
                "message", "Can you explain my lab report results? report " + report.getId(),
                "aiConsentGranted", false
        ));

        assertThat(response.get("responseType").asText()).isEqualTo("REPORT_ANALYSIS");
        assertThat(response.get("emergencyAlertTriggered").asBoolean()).isFalse();
        assertThat(response.get("llmUsed").asBoolean()).isFalse();
        assertThat(strings(response.get("executedAgents"))).contains("SAFETY", "REPORT_ANALYSIS", "KNOWLEDGE_RETRIEVAL", "EXPLAINABILITY");
        assertThat(response.get("structuredOutput").get("reportFound").asBoolean()).isTrue();
        assertThat(response.get("structuredOutput").get("reportId").asText()).isEqualTo(report.getId());
        assertThat(response.get("structuredOutput").get("extractedMetrics").toString()).contains("Hemoglobin").contains("11.2");
        assertThat(response.get("structuredOutput").get("extractedMetrics").toString()).doesNotContain("Chest pain");

        JsonNode sources = response.get("structuredOutput").get("knowledgeSources");
        assertThat(sources).isNotNull();
        assertThat(sources.isArray()).isTrue();
        assertThat(sources.size()).isGreaterThan(0);
        for (JsonNode source : sources) {
            assertThat(source.get("name").asText()).isNotBlank();
            assertThat(source.get("url").asText()).startsWith("https://");
            assertThat(source.get("publisher").asText()).isNotBlank();
        }

        JsonNode explain = response.get("structuredOutput").get("explainability");
        assertThat(explain).isNotNull();
        assertThat(explain.get("reasoningSummary").isArray()).isTrue();
        assertThat(explain.get("uncertainties").isArray()).isTrue();
        assertThat(explain.get("limitations").isArray()).isTrue();
        assertThat(explain.get("evidence").isArray()).isTrue();
        assertThat(mockAiProvider.callCount()).isZero();
    }

    @Test
    void reportAnalysisDoesNotExposeAnotherPatientsReport() throws Exception {
        Session owner = registerAndLogin("owner");
        Session other = registerAndLogin("other");
        PatientProfile ownerPatient = patientProfileRepository.findByUserId(owner.userId()).orElseThrow();
        MedicalReport report = seedReport(ownerPatient.getId(), "private.pdf", "Lipid");
        seedMetric(report.getId(), "LDL", "190", "mg/dL", "<100", "HIGH", "Above reference range.");

        String otherConversation = createConversation(other.token());
        JsonNode response = sendMessage(other.token(), otherConversation, Map.of(
                "message", "Explain my lab report " + report.getId(),
                "aiConsentGranted", false
        ));

        assertThat(response.get("structuredOutput").get("reportFound").asBoolean()).isFalse();
        assertThat(response.get("structuredOutput").toString()).doesNotContain("190");
        assertThat(response.get("structuredOutput").toString()).doesNotContain("private.pdf");

        String ownerConversation = createConversation(owner.token());
        JsonNode ownerResponse = sendMessage(owner.token(), ownerConversation, Map.of(
                "message", "Explain my lab report " + report.getId(),
                "aiConsentGranted", false
        ));
        assertThat(ownerResponse.get("structuredOutput").get("reportFound").asBoolean()).isTrue();
        assertThat(ownerResponse.get("structuredOutput").get("reportId").asText()).isEqualTo(report.getId());
    }

    @Test
    void knowledgeRetrievalReturnsTraceableSourcesOnly() throws Exception {
        mockAiProvider.enqueueContent(generalGuidanceJson());
        Session session = registerAndLogin("knowledge");
        String conversationId = createConversation(session.token());

        JsonNode response = sendMessage(session.token(), conversationId, Map.of(
                "message", "What is a healthy diet for high blood pressure?",
                "aiConsentGranted", true
        ));

        assertThat(strings(response.get("executedAgents"))).contains("KNOWLEDGE_RETRIEVAL");
        JsonNode sources = response.get("structuredOutput").get("knowledgeSources");
        assertThat(sources).isNotNull();
        assertThat(sources.size()).isGreaterThan(0);
        for (JsonNode source : sources) {
            String url = source.get("url").asText();
            String name = source.get("name").asText();
            String publisher = source.get("publisher").asText();
            assertThat(url).startsWith("https://");
            assertThat(name).isNotBlank();
            assertThat(publisher).isNotBlank();
            assertThat(url).doesNotContain("example.com");
        }
    }

    @Test
    void explainabilityContainsEvidenceUncertaintyAndLimitations() throws Exception {
        mockAiProvider.enqueueContent(symptomAssessmentJson());
        Session session = registerAndLogin("explain");
        String conversationId = createConversation(session.token());

        JsonNode response = sendMessage(session.token(), conversationId, Map.of(
                "message", "I have a mild headache and nausea for two days. Why did you suggest this?",
                "aiConsentGranted", true,
                "symptomContext", symptomContext(
                        "Persistent mild headache with nausea",
                        "2 days",
                        "MILD",
                        30,
                        false, false, false, false, false, false)
        ));

        assertThat(strings(response.get("executedAgents"))).contains("EXPLAINABILITY");
        JsonNode explain = response.get("structuredOutput").get("explainability");
        assertThat(explain).isNotNull();
        assertThat(explain.get("reasoningSummary").toString()).isNotBlank();
        assertThat(explain.get("uncertainties").size()).isGreaterThan(0);
        assertThat(explain.get("limitations").size()).isGreaterThan(0);
        assertThat(response.get("structuredOutput").toString().toLowerCase()).doesNotContain("chain_of_thought");
        assertThat(response.get("structuredOutput").toString().toLowerCase()).doesNotContain("chainofthought");
    }

    @Test
    void recentTurnsAreScopedToConversationAndPatient() throws Exception {
        Session session = registerAndLogin("turns");
        String conversationId = createConversation(session.token());
        mockAiProvider.enqueueContent(generalGuidanceJson());
        sendMessage(session.token(), conversationId, Map.of(
                "message", "What is a healthy diet for blood pressure?",
                "aiConsentGranted", true
        ));
        mockAiProvider.enqueueContent(generalGuidanceJson());
        sendMessage(session.token(), conversationId, Map.of(
                "message", "How much sleep should an adult get?",
                "aiConsentGranted", true
        ));

        List<AssistantAgentRequest.ConversationTurn> turns = persistenceService.getRecentTurns(session.userId(), conversationId, 8);
        assertThat(turns).isNotEmpty();
        assertThat(turns.size()).isLessThanOrEqualTo(8);

        String otherConversation = createConversation(session.token());
        List<AssistantAgentRequest.ConversationTurn> otherTurns = persistenceService.getRecentTurns(session.userId(), otherConversation, 8);
        assertThat(otherTurns).isEmpty();

        Session other = registerAndLogin("turns-other");
        org.junit.jupiter.api.Assertions.assertThrows(Exception.class,
                () -> persistenceService.getRecentTurns(other.userId(), conversationId, 8));
    }

    private MedicalReport seedReport(String patientId, String fileName, String type) {
        MedicalReport report = new MedicalReport();
        report.setPatientId(patientId);
        report.setFileName(fileName);
        report.setStoragePath("test-storage/" + fileName);
        report.setFileSizeBytes(1234);
        report.setReportType(type);
        report.setLabOrFacilityName("Test Lab");
        report.setReportDate(LocalDate.now());
        report.setAnalysisStatus("COMPLETED");
        report.setSummary("AI-generated explanation (grounded in extracted report values only): Summary for test.");
        report.setDisclaimer("MediBridge AI Report Analyzer provides informational explanations of extracted report values only.");
        report.setFindingsJson("[]");
        report.setUnclearDataWarningsJson("[]");
        report.setRecommendedQuestionsJson("[\"What should I discuss with my doctor?\"]");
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

    private Map<String, Object> symptomContext(String primarySymptoms, String duration, String severity, int age,
                                               boolean chestPain, boolean breathing, boolean weakness,
                                               boolean bleeding, boolean consciousness, boolean selfHarm) {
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
        return "{\n"
                + "  \"summary\": \"This is general health information about balanced eating and blood-pressure awareness.\",\n"
                + "  \"keyPoints\": [\"A balanced pattern often emphasizes vegetables, fruit, whole grains, and minimally processed foods.\", \"Reducing excess salt is commonly discussed for blood-pressure awareness.\"],\n"
                + "  \"limitations\": [\"This general information cannot determine your personal blood pressure or medical needs.\"],\n"
                + "  \"nextSteps\": [\"Discuss personal nutrition and blood-pressure questions with a licensed clinician.\"],\n"
                + "  \"questionsForDoctor\": [\"What nutrition approach is appropriate for my health history?\"],\n"
                + "  \"recommendedSpecialties\": [\"Primary Care\"],\n"
                + "  \"disclaimer\": \"This is general health information, not a medical diagnosis.\"\n"
                + "}";
    }

    private String symptomAssessmentJson() {
        return "{\n"
                + "  \"summary\": \"Your reported symptoms suggest a routine care check-in may be appropriate.\",\n"
                + "  \"urgencyLevel\": \"ROUTINE_CARE\",\n"
                + "  \"explanation\": \"Mild headache with nausea was considered using only the information you reported.\",\n"
                + "  \"uncertainties\": \"This guidance is limited to the information you provided and is not a clinical examination.\",\n"
                + "  \"recommendedNextSteps\": [\"Monitor your symptoms and seek care if they worsen.\"],\n"
                + "  \"recommendedSpecialties\": [\"Primary Care\"],\n"
                + "  \"questionsForDoctor\": [\"What could be causing these headaches?\"],\n"
                + "  \"warningSigns\": [\"Sudden severe headache\"],\n"
                + "  \"disclaimer\": \"This is not a medical diagnosis.\"\n"
                + "}";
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
                        .content(objectMapper.writeValueAsString(Map.of("title", "Phase 2 test"))))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).get("id").asText();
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
        String email = "p2." + label.replaceAll("[^a-zA-Z0-9]", "") + "." + suffix + "@example.org";
        String phone = String.format("+1666%07d", java.util.concurrent.ThreadLocalRandom.current().nextInt(10_000_000));
        Map<String, Object> registration = Map.of(
                "fullName", "Assistant Phase Two " + label,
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
        String token = objectMapper.readTree(login.getResponse().getContentAsString()).get("accessToken").asText();
        User user = userRepository.findByEmailIgnoreCase(email).orElseThrow();
        return new Session(token, user.getId());
    }

    private record Session(String token, String userId) {}
}
