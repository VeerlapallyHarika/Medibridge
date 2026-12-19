package com.medibridge.patient;

import com.medibridge.appointment.AppointmentDtos;
import com.medibridge.assessment.SymptomAssessmentDtos;
import com.medibridge.report.ReportDtos;
import jakarta.validation.constraints.NotBlank;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

public final class PatientDtos {

    private PatientDtos() {}

    public record PatientHealthProfileDto(
            String patientId,
            String fullName,
            LocalDate dateOfBirth,
            String gender,
            String bloodGroup,
            Double heightCm,
            Double weightKg,
            List<String> allergies,
            List<String> chronicConditions,
            List<String> currentMedications,
            String surgicalHistory,
            String emergencyContactName,
            String emergencyContactPhone,
            String emergencyContactRelation,
            int completionPercentage,
            Instant updatedAt
    ) {}

    public record UpdateHealthProfileRequest(
            String bloodGroup,
            Double heightCm,
            Double weightKg,
            List<String> allergies,
            List<String> chronicConditions,
            List<String> currentMedications,
            String surgicalHistory,
            String emergencyContactName,
            String emergencyContactPhone,
            String emergencyContactRelation
    ) {}

    public record PatientAccountSettingsDto(
            @NotBlank(message = "Full name is required") String fullName,
            String email,
            String phone,
            boolean emailNotifications,
            boolean appointmentReminders,
            boolean aiReportAlerts,
            boolean shareReportsWithBookedDoctors
    ) {}

    public record PatientDashboardData(
            AppointmentDtos.AppointmentDto upcomingAppointment,
            List<ReportDtos.MedicalReportDto> recentReports,
            List<SymptomAssessmentDtos.SymptomSessionSummary> recentAssessments,
            long unreadNotificationsCount,
            int profileCompletionPercentage
    ) {}
}
