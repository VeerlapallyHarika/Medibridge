package com.medibridge.assistant;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.io.ByteArrayOutputStream;
import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(MockAiProviderConfiguration.class)
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:unified_assistant_test;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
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
class UnifiedHealthAssistantIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private MockAiProvider mockAiProvider;
    @Autowired private UserRepository userRepository;
    @Autowired private PatientProfileRepository patientProfileRepository;
    @Autowired private MedicalReportRepository medicalReportRepository;
    @Autowired private ExtractedReportValueRepository extractedReportValueRepository;

    @BeforeEach
    void reset() {
        mockAiProvider.reset();
    }

    @Test
    void greetingRespondsFriendlyWithoutCallingSpecializedAgentsOrLlm() throws Exception {
        Session session = registerAndLogin("hello");
        String convId = createConversation(session.token());

        JsonNode res = sendMessage(session.token(), convId, Map.of(
                "message", "Hello",
                "aiConsentGranted", false
        ));

        assertThat(res.get("responseType").asText()).isEqualTo("GREETING");
        assertThat(res.get("runStatus").asText()).isEqualTo("COMPLETED");
        assertThat(res.get("llmUsed").asBoolean()).isFalse();
        assertThat(res.get("selectedAgents").toString()).contains("SAFETY").doesNotContain("SYMPTOM_ANALYSIS").doesNotContain("REPORT_ANALYSIS");
        assertThat(res.get("summary").asText()).containsIgnoringCase("MediBridge Health Assistant");
        assertThat(mockAiProvider.callCount()).isZero();
    }

    @Test
    void combinedSymptomAndReportMessageExecutesBothAgentsAndPreservesReportData() throws Exception {
        mockAiProvider.enqueueContent("""
                {
                  "summary": "Your extracted Hemoglobin of 11.2 g/dL is flagged LOW against the 13.0-17.0 reference range, which is worth discussing alongside your reported fatigue.",
                  "nextSteps": ["Review the low Hemoglobin value with your clinician.", "Share how long your fatigue has lasted."],
                  "questionsForDoctor": ["Could low hemoglobin be related to my fatigue?"]
                }
                """);
        Session session = registerAndLogin("combined");
        PatientProfile patient = patientProfileRepository.findByUserId(session.userId()).orElseThrow();
        MedicalReport report = seedReport(patient.getId(), "blood-report.pdf", "CBC", LocalDate.of(2026, 12, 1));
        seedMetric(report.getId(), "Hemoglobin", "11.2", "g/dL", "13.0-17.0", "LOW", "Below reference range.");
        seedMetric(report.getId(), "WBC", "11.8", "10^3/uL", "4.0-11.0", "HIGH", "Slightly above reference range.");

        String convId = createConversation(session.token());
        JsonNode res = sendMessage(session.token(), convId, Map.of(
                "message", "I have fatigue; check my blood report too",
                "aiConsentGranted", true
        ));

        assertThat(res.get("responseType").asText()).isEqualTo("COMBINED_ANALYSIS");
        assertThat(res.get("runStatus").asText()).isEqualTo("COMPLETED");
        assertThat(res.get("executedAgents").toString()).contains("SYMPTOM_ANALYSIS").contains("REPORT_ANALYSIS");
        assertThat(res.get("structuredOutput").get("reportFound").asBoolean()).isTrue();
        assertThat(res.get("structuredOutput").get("reportDate").asText()).isEqualTo("2026-12-01");
        assertThat(res.get("structuredOutput").get("extractedMetrics").toString())
                .contains("Hemoglobin").contains("11.2").contains("g/dL").contains("13.0-17.0");
        assertThat(res.get("structuredOutput").get("symptomStatus").asText()).isNotBlank();
    }

    @Test
    void uploadPdfThroughUnifiedChatAssociatesReportWithConversationAndSupportsWbcFollowUp() throws Exception {
        Session session = registerAndLogin("upload-followup");
        String convId = createConversation(session.token());

        byte[] pdfBytes = createSampleCbcPdf();
        MockMultipartFile pdf = new MockMultipartFile(
                "file", "cbc-lab-report.pdf", "application/pdf", pdfBytes);

        MvcResult uploadRes = mockMvc.perform(multipart("/api/v1/patient/assistant/conversations/" + convId + "/reports")
                        .file(pdf)
                        .param("message", "Please review my uploaded blood report")
                        .param("aiConsentGranted", "false")
                        .header("Authorization", "Bearer " + session.token()))
                .andExpect(status().isCreated())
                .andReturn();

        JsonNode uploadJson = objectMapper.readTree(uploadRes.getResponse().getContentAsString());
        assertThat(uploadJson.get("responseType").asText()).isEqualTo("REPORT_ANALYSIS");
        assertThat(uploadJson.get("structuredOutput").get("reportFound").asBoolean()).isTrue();
        assertThat(uploadJson.get("structuredOutput").get("fileName").asText()).isEqualTo("cbc-lab-report.pdf");

        // Verify conversation-scoped report listing
        MvcResult reportsRes = mockMvc.perform(get("/api/v1/patient/assistant/conversations/" + convId + "/reports")
                        .header("Authorization", "Bearer " + session.token()))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode reportsList = objectMapper.readTree(reportsRes.getResponse().getContentAsString());
        assertThat(reportsList.size()).isEqualTo(1);
        assertThat(reportsList.get(0).get("fileName").asText()).isEqualTo("cbc-lab-report.pdf");

        // Follow-up about WBC using conversation context
        JsonNode followUp = sendMessage(session.token(), convId, Map.of(
                "message", "What does the WBC value in my uploaded report mean?",
                "aiConsentGranted", false
        ));
        assertThat(followUp.get("responseType").asText()).isEqualTo("REPORT_ANALYSIS");
        assertThat(followUp.get("executedAgents").toString()).contains("REPORT_ANALYSIS");
        assertThat(followUp.get("structuredOutput").get("fileName").asText()).isEqualTo("cbc-lab-report.pdf");
    }

    @Test
    void symptomFollowUpRoutesBackToSymptomAgentWithConversationContext() throws Exception {
        Session session = registerAndLogin("sym-followup");
        String convId = createConversation(session.token());

        JsonNode first = sendMessage(session.token(), convId, Map.of(
                "message", "I have a headache",
                "aiConsentGranted", false
        ));
        assertThat(first.get("selectedAgents").toString()).contains("SYMPTOM_ANALYSIS");

        JsonNode second = sendMessage(session.token(), convId, Map.of(
                "message", "It started 2 days ago and feels moderate",
                "aiConsentGranted", false
        ));
        assertThat(second.get("selectedAgents").toString()).contains("SYMPTOM_ANALYSIS");
    }

    @Test
    void rejectsInvalidFileFormatAndEmptyMessageAndUnauthenticatedAccess() throws Exception {
        Session session = registerAndLogin("validation");
        String convId = createConversation(session.token());

        // Invalid file format
        MockMultipartFile txtFile = new MockMultipartFile(
                "file", "notes.txt", "text/plain", "not a pdf".getBytes());
        mockMvc.perform(multipart("/api/v1/patient/assistant/conversations/" + convId + "/reports")
                        .file(txtFile)
                        .header("Authorization", "Bearer " + session.token()))
                .andExpect(status().isBadRequest());

        // Empty message
        mockMvc.perform(post("/api/v1/patient/assistant/conversations/" + convId + "/messages")
                        .header("Authorization", "Bearer " + session.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"message\":\"   \",\"aiConsentGranted\":false}"))
                .andExpect(status().isBadRequest());

        // Unauthenticated
        mockMvc.perform(get("/api/v1/patient/assistant/conversations"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void enforcesCrossPatientIsolationOnConversationReports() throws Exception {
        Session owner = registerAndLogin("iso-owner");
        Session other = registerAndLogin("iso-other");
        String ownerConv = createConversation(owner.token());

        mockMvc.perform(get("/api/v1/patient/assistant/conversations/" + ownerConv + "/reports")
                        .header("Authorization", "Bearer " + other.token()))
                .andExpect(status().isNotFound());
    }

    @Test
    void combinedSynthesisFallsBackGracefullyWhenAiProviderReturnsError() throws Exception {
        // Queue malformed non-JSON so validator throws ServiceUnavailableException inside synthesis.
        mockAiProvider.enqueueContent("not-valid-json");
        Session session = registerAndLogin("ai-fallback");
        PatientProfile patient = patientProfileRepository.findByUserId(session.userId()).orElseThrow();
        MedicalReport report = seedReport(patient.getId(), "panel.pdf", "CBC", LocalDate.of(2026, 12, 5));
        seedMetric(report.getId(), "Hemoglobin", "12.0", "g/dL", "13.0-17.0", "LOW", "Below reference range.");

        String convId = createConversation(session.token());
        JsonNode res = sendMessage(session.token(), convId, Map.of(
                "message", "I have fatigue; check my blood report too",
                "aiConsentGranted", true
        ));

        assertThat(res.get("responseType").asText()).isEqualTo("COMBINED_ANALYSIS");
        assertThat(res.get("runStatus").asText()).isEqualTo("COMPLETED");
        assertThat(res.get("structuredOutput").get("reportFound").asBoolean()).isTrue();
        assertThat(res.get("structuredOutput").get("extractedMetrics").toString()).contains("Hemoglobin").contains("12.0");
    }

    private byte[] createSampleCbcPdf() throws Exception {
        try (PDDocument doc = new PDDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            PDPage page = new PDPage();
            doc.addPage(page);
            try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
                cs.beginText();
                cs.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 12);
                cs.setLeading(16f);
                cs.newLineAtOffset(50, 720);
                cs.showText("Complete Blood Count (CBC) Report");
                cs.newLine();
                cs.showText("WBC 11.8 10^3/uL 4.0-11.0");
                cs.newLine();
                cs.showText("Hemoglobin 11.2 g/dL 13.0-17.0");
                cs.endText();
            }
            doc.save(out);
            return out.toByteArray();
        }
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
        String email = "uni." + label.replaceAll("[^a-zA-Z0-9]", "") + "." + suffix + "@example.org";
        String phone = String.format("+1777%07d", java.util.concurrent.ThreadLocalRandom.current().nextInt(10_000_000));
        mockMvc.perform(post("/api/v1/auth/register/patient")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "fullName", "Unified Tester " + label,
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

    private record Session(String token, String userId) {}
}
