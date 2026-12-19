package com.medibridge.appointment;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;

public final class AppointmentDtos {

    private AppointmentDtos() {}

    public record AppointmentDto(
            String id,
            String referenceCode,
            String patientId,
            String patientName,
            String patientContactNumber,
            String doctorId,
            String doctorName,
            String doctorSpecialty,
            String hospitalId,
            String hospitalName,
            String departmentName,
            Instant scheduledAt,
            String preferredTimeNote,
            String requestType,
            int durationMinutes,
            ConsultationMode mode,
            AppointmentStatus status,
            String reasonForVisit,
            String symptomsSummary,
            List<String> attachedReportIds,
            String notesForDoctor,
            String cancellationReason,
            Instant createdAt,
            Instant updatedAt
    ) {}

    public record CreateAppointmentRequest(
            @NotBlank(message = "Doctor selection is required") String doctorId,
            String hospitalId,
            // Accepts ISO datetime (existing slot booking) or date-time string. For directory requests,
            // preferredDate/preferredTime may be used instead; service validates.
            String scheduledAt,
            String preferredDate,
            String preferredTime,
            String preferredTimeNote,
            @NotBlank(message = "Consultation mode is required") String mode,
            @NotBlank(message = "Reason for visit is required") @Size(min = 5, max = 2000) String reasonForVisit,
            @Size(max = 40, message = "Contact number is too long") String patientContactNumber,
            String symptomsSummary,
            List<String> attachedReportIds,
            String notesForDoctor
    ) {}

    public record CancelAppointmentRequest(
            @NotBlank(message = "Cancellation reason is required") String reason
    ) {}

    public record RescheduleAppointmentRequest(
            @NotBlank(message = "New scheduled date and time is required") String scheduledAt
    ) {}
}
