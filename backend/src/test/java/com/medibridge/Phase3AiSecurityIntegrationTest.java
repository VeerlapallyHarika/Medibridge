package com.medibridge;

import com.fasterxml.jackson.databind.ObjectMapper;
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
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.io.ByteArrayOutputStream;
import java.util.Map;
import java.util.UUID;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.greaterThanOrEqualTo;
import static org.hamcrest.Matchers.hasItem;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:phase3_ai_security_test;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
        // Force AI to be unconfigured so tests are deterministic and never make real provider calls,
        // even when a developer shell exports AI_* environment variables.
        "app.ai.provider=",
        "app.ai.api-key=",
        "app.ai.model=",
        "app.ai.base-url="
})
class Phase3AiSecurityIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;

    private String patientToken;

    @BeforeEach
    void setUp() throws Exception {
        String email = "phase3.patient+" + UUID.randomUUID() + "@example.org";
        Map<String, Object> reg = Map.of(
                "fullName", "Phase Three Patient",
                "email", email,
                "phone", "+15550001111",
                "dateOfBirth", "1990-01-01",
                "gender", "Female",
                "password", "StrongPass!2026",
                "confirmPassword", "StrongPass!2026",
                "acceptTerms", true,
                "acceptPrivacy", true
        );
        mockMvc.perform(post("/api/v1/auth/register/patient")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(reg)))
                .andExpect(status().isCreated());

        MvcResult login = mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email,
                                "password", "StrongPass!2026"
                        ))))
                .andExpect(status().isOk())
                .andReturn();
        patientToken = objectMapper.readTree(login.getResponse().getContentAsString()).get("accessToken").asText();
    }

    @Test
    void reportUploadWithoutAiConsentStillExtractsLocally() throws Exception {
        byte[] pdf = createSampleLabPdf();
        MockMultipartFile file = new MockMultipartFile("file", "lab.pdf", MediaType.APPLICATION_PDF_VALUE, pdf);

        mockMvc.perform(multipart("/api/v1/patient/reports/analyze")
                        .file(file)
                        .param("reportType", "Blood Panel")
                        .param("aiConsentGranted", "false")
                        .header("Authorization", "Bearer " + patientToken))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.extractedMetrics.length()", greaterThanOrEqualTo(2)))
                .andExpect(jsonPath("$.unclearDataWarnings", hasItem(containsString("consent"))));
    }

    @Test
    void invalidPdfIsRejected() throws Exception {
        MockMultipartFile file = new MockMultipartFile("file", "fake.pdf", MediaType.APPLICATION_PDF_VALUE, "not-a-pdf".getBytes());
        mockMvc.perform(multipart("/api/v1/patient/reports/analyze")
                        .file(file)
                        .param("aiConsentGranted", "false")
                        .header("Authorization", "Bearer " + patientToken))
                .andExpect(status().isBadRequest());
    }

    private byte[] createSampleLabPdf() throws Exception {
        try (PDDocument doc = new PDDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            PDPage page = new PDPage();
            doc.addPage(page);
            try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
                cs.beginText();
                cs.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 12);
                cs.setLeading(18f);
                cs.newLineAtOffset(50, 720);
                cs.showText("Clinical Laboratory Summary");
                cs.newLine();
                cs.showText("Hemoglobin: 10.2 g/dL (Ref: 12.0 - 16.0)");
                cs.newLine();
                cs.showText("Fasting Glucose: 132 mg/dL (70 - 99)");
                cs.newLine();
                cs.showText("Vitamin D: 24 ng/mL");
                cs.endText();
            }
            doc.save(out);
            return out.toByteArray();
        }
    }
}
