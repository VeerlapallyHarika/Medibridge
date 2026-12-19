package com.medibridge.doctor;

import com.medibridge.appointment.AppointmentDtos;
import com.medibridge.hospital.HospitalDtos;
import com.medibridge.patient.PatientDtos;
import com.medibridge.report.ReportDtos;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

public final class DoctorDtos {

    private DoctorDtos() {}

    public record DoctorDashboardData(
            HospitalDtos.DoctorDto profile,
            List<AppointmentDtos.AppointmentDto> todayAppointments,
            long pendingRequestsCount,
            long unreadNotificationsCount
    ) {}

    public record UpdateDoctorProfileRequest(
            String fullName,
            String specialty,
            String qualifications,
            @Min(0) @Max(70) Integer yearsOfExperience,
            String city,
            String bio,
            List<String> languages,
            List<String> consultationModes,
            BigDecimal consultationFee,
            Boolean acceptingNewPatients
    ) {}

    public record AvailabilityRuleDto(
            String id,
            String doctorId,
            String dayOfWeek,
            String startTime,
            String endTime,
            int slotDurationMinutes,
            String consultationMode,
            String hospitalId,
            boolean active
    ) {}

    public record SaveAvailabilityRuleRequest(
            String id,
            @NotBlank String dayOfWeek,
            @NotBlank String startTime,
            @NotBlank String endTime,
            @Min(10) @Max(120) int slotDurationMinutes,
            @NotBlank String consultationMode,
            String hospitalId,
            Boolean active
    ) {}

    public record AvailabilityExceptionDto(
            String id,
            String doctorId,
            LocalDate date,
            boolean available,
            String reason,
            String customStartTime,
            String customEndTime
    ) {}

    public record CreateAvailabilityExceptionRequest(
            @NotNull LocalDate date,
            boolean available,
            String reason,
            String customStartTime,
            String customEndTime
    ) {}

    public record AppointmentDecisionRequest(
            @NotBlank String decision,
            String reason
    ) {}

    public record UpdateAppointmentStatusRequest(
            @NotBlank String status,
            String reason
    ) {}

    public record AuthorizedPatientSummaryDto(
            String patientId,
            String fullName,
            Integer age,
            String gender,
            String bloodGroup,
            Instant lastAppointmentAt,
            Instant consentGrantedAt,
            List<String> consentScope
    ) {}

    public record AuthorizedPatientDetailResponse(
            AuthorizedPatientSummaryDto summary,
            PatientDtos.PatientHealthProfileDto healthProfile,
            List<ReportDtos.MedicalReportDto> sharedReports,
            List<AppointmentDtos.AppointmentDto> recentAppointments,
            List<ConsultationNoteDto> consultationNotes
    ) {}

    public record ConsultationNoteDto(
            String id,
            String appointmentId,
            String patientId,
            String patientName,
            String doctorId,
            String doctorName,
            String subjective,
            String objective,
            String assessment,
            String plan,
            boolean followUpRecommended,
            LocalDate followUpDate,
            Instant createdAt,
            Instant updatedAt
    ) {}

    public record SaveConsultationNoteRequest(
            String id,
            @NotBlank String appointmentId,
            String patientId,
            String patientName,
            @NotBlank String subjective,
            @NotBlank String objective,
            @NotBlank String assessment,
            @NotBlank String plan,
            boolean followUpRecommended,
            LocalDate followUpDate
    ) {}

    public record DoctorSettingsDto(
            boolean emailNotifications,
            boolean newRequestAlerts,
            boolean cancellationAlerts,
            int defaultAppointmentDurationMinutes,
            boolean autoAcceptReturningPatients
    ) {}

    public record SubmitProfileClaimRequest(
            @NotBlank(message = "Directory profile ID is required") String directoryProfileId,
            @NotBlank(message = "Full name is required") String fullName,
            @NotBlank(message = "Medical license number is required") String medicalLicenseNumber,
            @NotBlank(message = "Licensing authority is required") String licensingAuthority,
            @NotBlank(message = "Qualifications are required") String qualifications,
            @Min(0) @Max(70) int yearsOfExperience,
            String currentHospitalAffiliation,
            String proofNotes
    ) {}

    public record ProfileClaimDto(
            String id,
            String doctorProfileId,
            String directoryDoctorName,
            String status,
            String medicalLicenseNumber,
            String licensingAuthority,
            String reviewNotes,
            java.time.Instant createdAt,
            java.time.Instant reviewedAt
    ) {}
}
