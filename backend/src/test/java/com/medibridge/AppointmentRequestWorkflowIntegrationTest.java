package com.medibridge;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.medibridge.doctor.DoctorHospital;
import com.medibridge.doctor.DoctorHospitalRepository;
import com.medibridge.doctor.DoctorProfile;
import com.medibridge.doctor.DoctorProfileRepository;
import com.medibridge.hospital.Hospital;
import com.medibridge.hospital.HospitalRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:apptreq;MODE=MySQL;DB_CLOSE_DELAY=-1;DB_CLOSE_ON_EXIT=FALSE",
        "spring.flyway.clean-disabled=false"
})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AppointmentRequestWorkflowIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private HospitalRepository hospitalRepository;
    @Autowired private DoctorProfileRepository doctorProfileRepository;
    @Autowired private DoctorHospitalRepository doctorHospitalRepository;

    @Test
    void patientCanRequestDirectoryDoctorAppointment_andAccessIsScoped() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);

        Hospital hospitalA = new Hospital();
        hospitalA.setName("Test Hospital A " + suffix);
        hospitalA.setAddressLine("1 Test Street");
        hospitalA.setCity("Hyderabad");
        hospitalA.setState("Telangana");
        hospitalA.setCountry("India");
        hospitalA.setPhone("+914012345678");
        hospitalA.setFacilityType("GENERAL");
        hospitalA.setSourceName("Test Source");
        hospitalA.setSourceUrl("https://example.org/hospital-a-" + suffix);
        hospitalA.setListingStatus("SOURCE_LISTED");
        hospitalA = hospitalRepository.save(hospitalA);

        Hospital hospitalB = new Hospital();
        hospitalB.setName("Test Hospital B " + suffix);
        hospitalB.setAddressLine("2 Test Street");
        hospitalB.setCity("Hyderabad");
        hospitalB.setState("Telangana");
        hospitalB.setCountry("India");
        hospitalB.setPhone("+914087654321");
        hospitalB.setFacilityType("GENERAL");
        hospitalB.setSourceName("Test Source");
        hospitalB.setSourceUrl("https://example.org/hospital-b-" + suffix);
        hospitalB.setListingStatus("SOURCE_LISTED");
        hospitalB = hospitalRepository.save(hospitalB);

        DoctorProfile directoryDoctor = new DoctorProfile();
        directoryDoctor.setDisplayName("Dr Directory " + suffix);
        directoryDoctor.setSpecialty("General Medicine");
        directoryDoctor.setQualifications("MBBS");
        directoryDoctor.setYearsOfExperience(0);
        directoryDoctor.setCity("Hyderabad");
        directoryDoctor.setListingType(DoctorProfile.LISTING_DIRECTORY);
        directoryDoctor.setClaimStatus(DoctorProfile.CLAIM_UNCLAIMED);
        directoryDoctor.setMediBridgeRegistered(false);
        directoryDoctor.setMediBridgeCredentialVerified(false);
        directoryDoctor.setLiveMediBridgeAvailability(false);
        directoryDoctor.setBookingEnabled(false);
        directoryDoctor.setAcceptingNewPatients(false);
        directoryDoctor.setSourceName("Test Source");
        directoryDoctor.setSourceUrl("https://example.org/doctor-" + suffix);
        directoryDoctor = doctorProfileRepository.save(directoryDoctor);

        DoctorHospital affiliation = new DoctorHospital();
        affiliation.setDoctorId(directoryDoctor.getId());
        affiliation.setHospitalId(hospitalA.getId());
        affiliation.setPrimary(true);
        affiliation.setActive(true);
        doctorHospitalRepository.save(affiliation);

        String patient1Token = registerAndLogin("patient1-" + suffix + "@example.org", "Patient One " + suffix, "+919900000001");
        String patient2Token = registerAndLogin("patient2-" + suffix + "@example.org", "Patient Two " + suffix, "+919900000002");

        String futureDate = LocalDate.now().plusDays(3).toString();

        // Invalid date
        mockMvc.perform(post("/api/v1/patient/appointments")
                        .header("Authorization", "Bearer " + patient1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "doctorId", directoryDoctor.getId(),
                                "hospitalId", hospitalA.getId(),
                                "preferredDate", "2020-01-01",
                                "preferredTime", "10:00",
                                "mode", "IN_PERSON",
                                "reasonForVisit", "Routine consultation",
                                "patientContactNumber", "+919900000001"
                        ))))
                .andExpect(status().isBadRequest());

        // Missing contact number for directory request
        mockMvc.perform(post("/api/v1/patient/appointments")
                        .header("Authorization", "Bearer " + patient1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "doctorId", directoryDoctor.getId(),
                                "hospitalId", hospitalA.getId(),
                                "preferredDate", futureDate,
                                "preferredTime", "10:00",
                                "mode", "IN_PERSON",
                                "reasonForVisit", "Routine consultation"
                        ))))
                .andExpect(status().isBadRequest());

        // Wrong hospital-doctor association
        mockMvc.perform(post("/api/v1/patient/appointments")
                        .header("Authorization", "Bearer " + patient1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "doctorId", directoryDoctor.getId(),
                                "hospitalId", hospitalB.getId(),
                                "preferredDate", futureDate,
                                "preferredTime", "10:00",
                                "mode", "IN_PERSON",
                                "reasonForVisit", "Routine consultation",
                                "patientContactNumber", "+919900000001"
                        ))))
                .andExpect(status().isBadRequest());

        // Successful directory request -> PENDING_HOSPITAL_CONFIRMATION
        MvcResult createRes = mockMvc.perform(post("/api/v1/patient/appointments")
                        .header("Authorization", "Bearer " + patient1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "doctorId", directoryDoctor.getId(),
                                "hospitalId", hospitalA.getId(),
                                "preferredDate", futureDate,
                                "preferredTime", "10:30",
                                "preferredTimeNote", "Morning 10:00-11:00",
                                "mode", "IN_PERSON",
                                "reasonForVisit", "Persistent cough and fever",
                                "patientContactNumber", "+919900000001",
                                "notesForDoctor", "No known allergies"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("PENDING_HOSPITAL_CONFIRMATION"))
                .andExpect(jsonPath("$.referenceCode").isNotEmpty())
                .andExpect(jsonPath("$.doctorId").value(directoryDoctor.getId()))
                .andExpect(jsonPath("$.hospitalId").value(hospitalA.getId()))
                .andExpect(jsonPath("$.patientContactNumber").value("+919900000001"))
                .andReturn();

        JsonNode created = objectMapper.readTree(createRes.getResponse().getContentAsString());
        String appointmentId = created.get("id").asText();
        assertThat(created.get("referenceCode").asText()).startsWith("MB-");

        // Patient can list own requests
        mockMvc.perform(get("/api/v1/patient/appointments")
                        .header("Authorization", "Bearer " + patient1Token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.id=='" + appointmentId + "')].status").value("PENDING_HOSPITAL_CONFIRMATION"));

        // Patient can get own request
        mockMvc.perform(get("/api/v1/patient/appointments/" + appointmentId)
                        .header("Authorization", "Bearer " + patient1Token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(appointmentId));

        // Another patient cannot access it
        mockMvc.perform(get("/api/v1/patient/appointments/" + appointmentId)
                        .header("Authorization", "Bearer " + patient2Token))
                .andExpect(status().isNotFound());

        // Unauthenticated cannot access
        mockMvc.perform(get("/api/v1/patient/appointments/" + appointmentId))
                .andExpect(status().isUnauthorized());

        // Unauthorized confirmation attempt by patient (doctor endpoint requires doctor role)
        mockMvc.perform(post("/api/v1/doctor/appointments/" + appointmentId + "/decision")
                        .header("Authorization", "Bearer " + patient1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("decision", "APPROVE"))))
                .andExpect(status().isForbidden());

        // Unauthorized status change by patient via hospital-admin endpoint
        mockMvc.perform(patch("/api/v1/hospital-admin/appointments/" + appointmentId + "/status")
                        .header("Authorization", "Bearer " + patient1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("status", "CONFIRMED"))))
                .andExpect(status().isForbidden());

        // Patient can cancel own pending request
        mockMvc.perform(post("/api/v1/patient/appointments/" + appointmentId + "/cancel")
                        .header("Authorization", "Bearer " + patient1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("reason", "No longer needed"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("CANCELLED"));

        // Another patient cannot cancel it
        mockMvc.perform(post("/api/v1/patient/appointments/" + appointmentId + "/cancel")
                        .header("Authorization", "Bearer " + patient2Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("reason", "Trying to cancel"))))
                .andExpect(status().isNotFound());
    }

    private String registerAndLogin(String email, String fullName, String phone) throws Exception {
        MvcResult regRes = mockMvc.perform(post("/api/v1/auth/register/patient")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.ofEntries(
                                Map.entry("fullName", fullName),
                                Map.entry("email", email),
                                Map.entry("phone", phone),
                                Map.entry("dateOfBirth", "1992-05-14"),
                                Map.entry("gender", "Male"),
                                Map.entry("password", "StrongPass!2026"),
                                Map.entry("confirmPassword", "StrongPass!2026"),
                                Map.entry("acceptTerms", true),
                                Map.entry("acceptPrivacy", true)
                        ))))
                .andReturn();
        if (regRes.getResponse().getStatus() != 201) {
            throw new AssertionError("register failed: " + regRes.getResponse().getStatus() + " body=" + regRes.getResponse().getContentAsString());
        }

        MvcResult loginRes = mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email,
                                "password", "StrongPass!2026"
                        ))))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(loginRes.getResponse().getContentAsString()).get("accessToken").asText();
    }
}