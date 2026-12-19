package com.medibridge.hospital;

import com.medibridge.appointment.AppointmentDtos;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;

import java.util.List;

public final class HospitalAdminDtos {

    private HospitalAdminDtos() {}

    public record HospitalDashboardData(
            HospitalDtos.HospitalDto hospital,
            long departmentsCount,
            long activeDoctorsCount,
            long todayAppointmentsCount,
            long pendingAppointmentsCount,
            List<AppointmentDtos.AppointmentDto> recentAppointments
    ) {}

    public record UpdateHospitalProfileRequest(
            String name,
            String type,
            String addressLine,
            String city,
            String state,
            String postalCode,
            String phone,
            String email,
            String website,
            String operatingHours,
            List<String> specialties,
            String description,
            Boolean emergencyAvailable,
            Boolean telehealthSupported
    ) {}

    public record SaveDepartmentRequest(
            @NotBlank(message = "Department name is required") String name,
            String description,
            String headDoctorName,
            Boolean active
    ) {}

    public record InviteDoctorRequest(
            @NotBlank @Email String email,
            @NotBlank String fullName,
            @NotBlank String specialty,
            String departmentId,
            @NotBlank String medicalLicenseNumber
    ) {}

    public record UpdateDoctorAffiliationRequest(
            String departmentId,
            Boolean active
    ) {}

    public record HospitalAppointmentStatusRequest(
            @NotBlank String status,
            String reason
    ) {}

    public record HospitalSettingsDto(
            boolean autoConfirmAppointments,
            boolean allowTelehealth,
            int defaultSlotDurationMinutes,
            int cancellationWindowHours,
            boolean notifyOnNewAppointmentRequest
    ) {}
}
