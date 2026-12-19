package com.medibridge.user;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import java.time.Instant;
import java.util.List;

public final class AdminDtos {

    private AdminDtos() {
    }

    public record PlatformAdminDashboardData(
            long totalUsersCount,
            long pendingHospitalVerificationsCount,
            long pendingDoctorVerificationsCount,
            long securityAlertsCount,
            long aiSessionsTodayCount,
            List<SecurityAuditLogDto> recentAuditLogs
    ) {
    }

    public record UserAccountSummaryDto(
            String id,
            String fullName,
            String email,
            UserRole role,
            UserStatus status,
            VerificationStatus verificationStatus,
            Instant createdAt,
            Instant lastLoginAt
    ) {
    }

    public record UpdateUserStatusRequest(
            @NotNull UserStatus status,
            String reason
    ) {
    }

    public record HospitalVerificationRequestDto(
            String id,
            String hospitalId,
            String hospitalName,
            String city,
            String state,
            String accreditationNumber,
            String submittedByEmail,
            List<String> documentUrls,
            VerificationStatus status,
            String reviewNotes,
            Instant submittedAt,
            Instant reviewedAt
    ) {
    }

    public record DoctorVerificationRequestDto(
            String id,
            String doctorId,
            String doctorName,
            String email,
            String specialty,
            String medicalLicenseNumber,
            String licensingAuthority,
            String hospitalName,
            List<String> documentUrls,
            VerificationStatus status,
            String reviewNotes,
            Instant submittedAt,
            Instant reviewedAt
    ) {
    }

    public record VerificationReviewRequest(
            @NotNull VerificationStatus decision,
            @NotBlank String reviewNotes
    ) {
    }

    public record PermissionItemDto(
            String key,
            String label,
            String category,
            boolean enabled
    ) {
    }

    public record RolePermissionConfigDto(
            UserRole role,
            String description,
            List<PermissionItemDto> permissions,
            Instant updatedAt
    ) {
    }

    public record UpdateRolePermissionsRequest(
            @NotNull List<String> permissionKeys
    ) {
    }

    public record SecurityAuditLogDto(
            String id,
            Instant timestamp,
            String actorId,
            String actorEmail,
            String actorRole,
            String action,
            String resourceType,
            String resourceId,
            String ipAddress,
            String severity,
            String outcome,
            String details
    ) {
    }

    public record AiActivityLogDto(
            String id,
            Instant timestamp,
            String sessionId,
            String featureType,
            String userRole,
            String urgencyOrStatus,
            boolean emergencyFlagged,
            boolean unclearDataFlagged,
            Long latencyMs,
            String modelVersion,
            boolean disclaimerDisplayed
    ) {
    }

    public record PlatformSettingsDto(
            boolean symptomAssistantEnabled,
            boolean reportAnalyzerEnabled,
            boolean requireDoctorVerificationBeforeBooking,
            boolean requireHospitalVerificationBeforeListing,
            @Min(1) @Max(50) int maxReportUploadSizeMb,
            @Min(30) @Max(3650) int auditRetentionDays,
            boolean maintenanceMode,
            String emergencyBannerText
    ) {
    }
}
