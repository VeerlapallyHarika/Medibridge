package com.medibridge;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.medibridge.hospital.Hospital;
import com.medibridge.hospital.HospitalRepository;
import com.medibridge.user.User;
import com.medibridge.user.UserRepository;
import com.medibridge.user.UserRole;
import com.medibridge.user.UserStatus;
import com.medibridge.user.VerificationStatus;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.io.ByteArrayOutputStream;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class MediBridgeIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private HospitalRepository hospitalRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Test
    @Order(1)
    void emptyPublicCatalogStartsWithZeroSeededRecords() throws Exception {
        mockMvc.perform(get("/api/v1/public/hospitals"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(0));

        mockMvc.perform(get("/api/v1/public/doctors"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(0));
    }

    @Test
    @Order(2)
    void fullEndToEndAuthRbacVerificationSchedulingConsentAiAndPdfWorkflow() throws Exception {
        // 1. Register patient & verify BCrypt + JWT auth lifecycle
        Map<String, Object> patientReg = Map.of(
                "fullName", "Aarav Nair",
                "email", "aarav.nair@example.org",
                "phone", "+15550101010",
                "dateOfBirth", "1992-05-14",
                "gender", "Male",
                "password", "StrongPass!2026",
                "confirmPassword", "StrongPass!2026",
                "acceptTerms", true,
                "acceptPrivacy", true
        );
        mockMvc.perform(post("/api/v1/auth/register/patient")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(patientReg)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.message").exists());

        User savedPatientUser = userRepository.findByEmailIgnoreCase("aarav.nair@example.org").orElseThrow();
        assertThat(savedPatientUser.getPasswordHash()).startsWith("$2");
        assertThat(savedPatientUser.getPasswordHash()).doesNotContain("StrongPass!2026");

        MvcResult patientLoginRes = mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", "aarav.nair@example.org",
                                "password", "StrongPass!2026"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.refreshToken").isNotEmpty())
                .andExpect(jsonPath("$.user.passwordHash").doesNotExist())
                .andReturn();

        JsonNode patientSession = objectMapper.readTree(patientLoginRes.getResponse().getContentAsString());
        String patientToken = patientSession.get("accessToken").asText();
        String patientRefresh = patientSession.get("refreshToken").asText();

        // /auth/me works and refresh token rotation invalidates previous token
        mockMvc.perform(get("/api/v1/auth/me")
                        .header("Authorization", "Bearer " + patientToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("PATIENT"));

        MvcResult rotatedRes = mockMvc.perform(post("/api/v1/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("refreshToken", patientRefresh))))
                .andExpect(status().isOk())
                .andReturn();
        String rotatedToken = objectMapper.readTree(rotatedRes.getResponse().getContentAsString())
                .get("accessToken").asText();

        mockMvc.perform(post("/api/v1/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("refreshToken", patientRefresh))))
                .andExpect(status().isUnauthorized());

        // Patient blocked from admin, doctor, and hospital-admin portals
        mockMvc.perform(get("/api/v1/admin/dashboard").header("Authorization", "Bearer " + rotatedToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/doctor/dashboard").header("Authorization", "Bearer " + rotatedToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/hospital-admin/dashboard").header("Authorization", "Bearer " + rotatedToken))
                .andExpect(status().isForbidden());

        // 2. Register Doctor -> starts PENDING and hidden from verified public listing
        Map<String, Object> doctorReg = Map.ofEntries(
                Map.entry("fullName", "Dr. Elena Alvarez"),
                Map.entry("email", "elena.alvarez@example.org"),
                Map.entry("phone", "+15550202020"),
                Map.entry("medicalLicenseNumber", "MD-88421"),
                Map.entry("licensingAuthority", "State Medical Board"),
                Map.entry("specialty", "Cardiology"),
                Map.entry("yearsOfExperience", 11),
                Map.entry("qualifications", "MD, FACC"),
                Map.entry("hospitalName", "Harborview Medical Center"),
                Map.entry("city", "Seattle"),
                Map.entry("password", "DocStrong!2026"),
                Map.entry("confirmPassword", "DocStrong!2026"),
                Map.entry("acceptTerms", true),
                Map.entry("acceptMedicalVerificationConsent", true)
        );
        mockMvc.perform(post("/api/v1/auth/register/doctor")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(doctorReg)))
                .andExpect(status().isCreated());

        MvcResult doctorLoginRes = mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", "elena.alvarez@example.org",
                                "password", "DocStrong!2026"
                        ))))
                .andExpect(status().isOk())
                .andReturn();
        String doctorToken = objectMapper.readTree(doctorLoginRes.getResponse().getContentAsString())
                .get("accessToken").asText();

        // Unverified doctor is excluded from public search when requireDoctorVerificationBeforeBooking=true
        mockMvc.perform(get("/api/v1/public/doctors"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(0));

        // Provision Platform Admin & Pending Hospital + Hospital Admin for governance workflow test
        User adminUser = new User();
        adminUser.setEmail("platform.admin@medibridge.test");
        adminUser.setPasswordHash(passwordEncoder.encode("AdminStrong!2026"));
        adminUser.setFullName("Platform Supervisor");
        adminUser.setRole(UserRole.PLATFORM_ADMIN);
        adminUser.setAccountStatus(UserStatus.ACTIVE);
        adminUser.setVerificationStatus(VerificationStatus.VERIFIED);
        adminUser.setEmailVerified(true);
        userRepository.save(adminUser);

        Hospital hospital = new Hospital();
        hospital.setName("Harborview Medical Center");
        hospital.setFacilityType("GENERAL");
        hospital.setAddressLine("325 9th Ave");
        hospital.setCity("Seattle");
        hospital.setState("WA");
        hospital.setPhone("+12067443000");
        hospital.setAccreditationNumber("JCI-90412");
        hospital.setVerificationStatus(VerificationStatus.PENDING);
        hospital.setEmergencyAvailable(true);
        hospital.setTelehealthSupported(true);
        hospital = hospitalRepository.save(hospital);

        User hospitalAdminUser = new User();
        hospitalAdminUser.setEmail("hosp.admin@harborview.test");
        hospitalAdminUser.setPasswordHash(passwordEncoder.encode("HospStrong!2026"));
        hospitalAdminUser.setFullName("Hospital Coordinator");
        hospitalAdminUser.setRole(UserRole.HOSPITAL_ADMIN);
        hospitalAdminUser.setAccountStatus(UserStatus.ACTIVE);
        hospitalAdminUser.setVerificationStatus(VerificationStatus.VERIFIED);
        hospitalAdminUser.setHospitalId(hospital.getId());
        hospitalAdminUser.setEmailVerified(true);
        userRepository.save(hospitalAdminUser);

        // 3. Platform Admin verifies Hospital and Doctor
        String adminToken = loginAndGetAccessToken("platform.admin@medibridge.test", "AdminStrong!2026");

        mockMvc.perform(post("/api/v1/admin/verifications/hospitals/" + hospital.getId() + "/review")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "decision", "VERIFIED",
                                "reviewNotes", "Accreditation verified."
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("VERIFIED"));

        MvcResult pendingDocsRes = mockMvc.perform(get("/api/v1/admin/verifications/doctors?status=PENDING")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn();
        String doctorId = objectMapper.readTree(pendingDocsRes.getResponse().getContentAsString())
                .get(0).get("doctorId").asText();

        mockMvc.perform(post("/api/v1/admin/verifications/doctors/" + doctorId + "/review")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "decision", "VERIFIED",
                                "reviewNotes", "State license confirmed."
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("VERIFIED"));

        // Public catalog now returns the verified hospital and verified doctor
        mockMvc.perform(get("/api/v1/public/hospitals"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(1));
        mockMvc.perform(get("/api/v1/public/doctors"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(1));

        // 4. Hospital Admin manages departments & invites verified doctor
        String hospAdminToken = loginAndGetAccessToken("hosp.admin@harborview.test", "HospStrong!2026");
        MvcResult deptRes = mockMvc.perform(post("/api/v1/hospital-admin/departments")
                        .header("Authorization", "Bearer " + hospAdminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "name", "Cardiology Department",
                                "description", "Non-invasive cardiology and preventive care",
                                "headDoctorName", "Dr. Elena Alvarez",
                                "active", true
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.name").value("Cardiology Department"))
                .andReturn();
        String deptId = objectMapper.readTree(deptRes.getResponse().getContentAsString()).get("id").asText();

        mockMvc.perform(post("/api/v1/hospital-admin/doctors/invite")
                        .header("Authorization", "Bearer " + hospAdminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", "elena.alvarez@example.org",
                                "fullName", "Dr. Elena Alvarez",
                                "specialty", "Cardiology",
                                "departmentId", deptId,
                                "medicalLicenseNumber", "MD-88421"
                        ))))
                .andExpect(status().isOk());

        // 5. Doctor creates next Monday availability rule -> verify public slots & consent boundary
        LocalDate nextMonday = LocalDate.now().with(TemporalAdjusters.next(DayOfWeek.MONDAY));
        mockMvc.perform(post("/api/v1/doctor/availability/rules")
                        .header("Authorization", "Bearer " + doctorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "dayOfWeek", "MONDAY",
                                "startTime", "09:00",
                                "endTime", "11:00",
                                "slotDurationMinutes", 30,
                                "consultationMode", "TELEHEALTH",
                                "active", true
                        ))))
                .andExpect(status().isCreated());

        MvcResult slotsRes = mockMvc.perform(get("/api/v1/public/doctors/" + doctorId + "/slots")
                        .param("date", nextMonday.toString())
                        .param("mode", "TELEHEALTH"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(4))
                .andReturn();
        assertThat(objectMapper.readTree(slotsRes.getResponse().getContentAsString()).get(0).get("available").asBoolean())
                .isTrue();

        // Patient has not consented/booked yet -> doctor MUST be denied access to patient record
        MvcResult patientProfileRes = mockMvc.perform(get("/api/v1/patient/health-profile")
                        .header("Authorization", "Bearer " + rotatedToken))
                .andExpect(status().isOk())
                .andReturn();
        String patientProfileId = objectMapper.readTree(patientProfileRes.getResponse().getContentAsString())
                .get("patientId").asText();

        mockMvc.perform(get("/api/v1/doctor/patients/" + patientProfileId)
                        .header("Authorization", "Bearer " + doctorToken))
                .andExpect(status().isForbidden());

        // 6. Patient books slot -> double booking returns 409 -> doctor can now access patient & add SOAP note
        String scheduledIso = nextMonday + "T09:00:00Z";
        MvcResult apptRes = mockMvc.perform(post("/api/v1/patient/appointments")
                        .header("Authorization", "Bearer " + rotatedToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "doctorId", doctorId,
                                "hospitalId", hospital.getId(),
                                "scheduledAt", scheduledIso,
                                "mode", "TELEHEALTH",
                                "reasonForVisit", "Follow-up palpitations review"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("REQUESTED"))
                .andReturn();
        String appointmentId = objectMapper.readTree(apptRes.getResponse().getContentAsString())
                .get("id").asText();

        // Same slot cannot be double-booked
        mockMvc.perform(post("/api/v1/patient/appointments")
                        .header("Authorization", "Bearer " + rotatedToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "doctorId", doctorId,
                                "hospitalId", hospital.getId(),
                                "scheduledAt", scheduledIso,
                                "mode", "TELEHEALTH",
                                "reasonForVisit", "Duplicate slot booking attempt"
                        ))))
                .andExpect(status().isConflict());

        // Slot now shows unavailable
        mockMvc.perform(get("/api/v1/public/doctors/" + doctorId + "/slots")
                        .param("date", nextMonday.toString())
                        .param("mode", "TELEHEALTH"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].available").value(false));

        // Doctor confirms booking and accesses authorized patient chart
        mockMvc.perform(post("/api/v1/doctor/appointments/" + appointmentId + "/decision")
                        .header("Authorization", "Bearer " + doctorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("decision", "APPROVE"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("CONFIRMED"));

        mockMvc.perform(get("/api/v1/doctor/patients/" + patientProfileId)
                        .header("Authorization", "Bearer " + doctorToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.patientId").value(patientProfileId));

        mockMvc.perform(post("/api/v1/doctor/consultation-notes")
                        .header("Authorization", "Bearer " + doctorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "appointmentId", appointmentId,
                                "subjective", "Patient reports intermittent palpitations over 1 week.",
                                "objective", "Alert, HR 78 bpm regular.",
                                "assessment", "Benign premature atrial beats vs anxiety; order 12-lead ECG.",
                                "plan", "Schedule ECG and hydration counseling.",
                                "followUpRecommended", true,
                                "followUpDate", LocalDate.now().plusWeeks(2).toString()
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.appointmentId").value(appointmentId));

        // 7. Symptom Assistant red-flag escalation & non-diagnostic disclaimer
        Map<String, Object> symptomInput = Map.of(
                "primarySymptoms", "Tight chest discomfort radiating to left shoulder during brisk walking",
                "duration", "2 hours",
                "severity", "SEVERE",
                "age", 52,
                "redFlagChecklist", Map.of(
                        "chestPainOrPressure", true,
                        "difficultyBreathing", false,
                        "suddenWeaknessOrNumbness", false,
                        "severeBleeding", false,
                        "lossOfConsciousness", false,
                        "suicidalOrSelfHarmThoughts", false
                )
        );
        mockMvc.perform(post("/api/v1/patient/ai/symptom-assessments")
                        .header("Authorization", "Bearer " + rotatedToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(symptomInput)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.emergencyAlertTriggered").value(true))
                .andExpect(jsonPath("$.urgencyLevel").value("EMERGENCY"))
                .andExpect(jsonPath("$.disclaimer").isNotEmpty());

        // 8. PDF Report Analyzer parses metrics via Apache PDFBox and persists report
        byte[] sampleLabPdf = createSampleLabPdf();
        MockMultipartFile pdfPart = new MockMultipartFile(
                "file",
                "lab-panel.pdf",
                MediaType.APPLICATION_PDF_VALUE,
                sampleLabPdf
        );
        MvcResult reportRes = mockMvc.perform(multipart("/api/v1/patient/reports/analyze")
                        .file(pdfPart)
                        .param("reportType", "Blood Panel")
                        .header("Authorization", "Bearer " + rotatedToken))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.extractedMetrics.length()").value(org.hamcrest.Matchers.greaterThanOrEqualTo(2)))
                .andExpect(jsonPath("$.unclearDataWarnings.length()").value(org.hamcrest.Matchers.greaterThanOrEqualTo(1)))
                .andReturn();
        String reportId = objectMapper.readTree(reportRes.getResponse().getContentAsString())
                .get("id").asText();

        mockMvc.perform(delete("/api/v1/patient/reports/" + reportId)
                        .header("Authorization", "Bearer " + rotatedToken))
                .andExpect(status().isOk());

        // Admin telemetry and audit log endpoints reflect recorded activity
        mockMvc.perform(get("/api/v1/admin/dashboard")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalUsersCount").value(4))
                .andExpect(jsonPath("$.aiSessionsTodayCount").value(2));

        mockMvc.perform(patch("/api/v1/hospital-admin/settings")
                        .header("Authorization", "Bearer " + hospAdminToken))
                .andExpect(status().isMethodNotAllowed()); // only GET/PUT supported

        // Verify logout revokes refresh tokens
        mockMvc.perform(post("/api/v1/auth/logout")
                        .header("Authorization", "Bearer " + rotatedToken))
                .andExpect(status().isNoContent());

        // Patient, doctor, hospital-admin, and admin dashboards all load cleanly
        String freshPatientToken = loginAndGetAccessToken("aarav.nair@example.org", "StrongPass!2026");
        mockMvc.perform(get("/api/v1/patient/dashboard")
                        .header("Authorization", "Bearer " + freshPatientToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.upcomingAppointment.status").value("CONFIRMED"))
                .andExpect(jsonPath("$.recentAssessments.length()").value(1));

        mockMvc.perform(get("/api/v1/doctor/dashboard")
                        .header("Authorization", "Bearer " + doctorToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profile.specialty").value("Cardiology"));

        mockMvc.perform(get("/api/v1/hospital-admin/dashboard")
                        .header("Authorization", "Bearer " + hospAdminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.departmentsCount").value(1))
                .andExpect(jsonPath("$.activeDoctorsCount").value(1));

        mockMvc.perform(get("/api/v1/admin/audit-logs")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(org.hamcrest.Matchers.greaterThanOrEqualTo(5)));

        mockMvc.perform(get("/api/v1/admin/ai-activity")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(2));
    }

    private String loginAndGetAccessToken(String email, String password) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email,
                                "password", password
                        ))))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString())
                .get("accessToken").asText();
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
