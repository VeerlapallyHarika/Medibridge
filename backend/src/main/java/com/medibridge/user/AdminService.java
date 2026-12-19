package com.medibridge.user;

import com.fasterxml.jackson.core.type.TypeReference;
import com.medibridge.audit.AiActivityEvent;
import com.medibridge.audit.AiActivityEventRepository;
import com.medibridge.audit.AuditEvent;
import com.medibridge.audit.AuditEventRepository;
import com.medibridge.audit.AuditService;
import com.medibridge.common.PaginatedResponse;
import com.medibridge.config.JsonHelper;
import com.medibridge.doctor.DoctorHospital;
import com.medibridge.doctor.DoctorHospitalRepository;
import com.medibridge.doctor.DoctorProfile;
import com.medibridge.doctor.DoctorProfileRepository;
import com.medibridge.exception.BadRequestException;
import com.medibridge.exception.ResourceNotFoundException;
import com.medibridge.hospital.Hospital;
import com.medibridge.hospital.HospitalRepository;
import com.medibridge.notification.NotificationService;
import com.medibridge.security.AuthenticatedUser;
import com.medibridge.security.SecurityUtils;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Set;

@Service
public class AdminService {

    private final UserRepository userRepository;
    private final HospitalRepository hospitalRepository;
    private final DoctorProfileRepository doctorProfileRepository;
    private final DoctorHospitalRepository doctorHospitalRepository;
    private final RolePermissionRepository rolePermissionRepository;
    private final PlatformSettingsRepository platformSettingsRepository;
    private final AuditEventRepository auditEventRepository;
    private final AiActivityEventRepository aiActivityEventRepository;
    private final AuditService auditService;
    private final NotificationService notificationService;
    private final JsonHelper jsonHelper;

    public AdminService(
            UserRepository userRepository,
            HospitalRepository hospitalRepository,
            DoctorProfileRepository doctorProfileRepository,
            DoctorHospitalRepository doctorHospitalRepository,
            RolePermissionRepository rolePermissionRepository,
            PlatformSettingsRepository platformSettingsRepository,
            AuditEventRepository auditEventRepository,
            AiActivityEventRepository aiActivityEventRepository,
            AuditService auditService,
            NotificationService notificationService,
            JsonHelper jsonHelper
    ) {
        this.userRepository = userRepository;
        this.hospitalRepository = hospitalRepository;
        this.doctorProfileRepository = doctorProfileRepository;
        this.doctorHospitalRepository = doctorHospitalRepository;
        this.rolePermissionRepository = rolePermissionRepository;
        this.platformSettingsRepository = platformSettingsRepository;
        this.auditEventRepository = auditEventRepository;
        this.aiActivityEventRepository = aiActivityEventRepository;
        this.auditService = auditService;
        this.notificationService = notificationService;
        this.jsonHelper = jsonHelper;
    }

    @Transactional(readOnly = true)
    public AdminDtos.PlatformAdminDashboardData getDashboard() {
        long totalUsers = userRepository.count();
        long pendingHospitals = hospitalRepository.countByVerificationStatus(VerificationStatus.PENDING);
        long pendingDoctors = doctorProfileRepository.countByVerificationStatus(VerificationStatus.PENDING);
        long alertsCount = auditEventRepository.countBySeverityIn(List.of("WARNING", "CRITICAL"));
        long aiSessionsToday = aiActivityEventRepository.countByCreatedAtAfter(Instant.now().minus(24, ChronoUnit.HOURS));
        List<AdminDtos.SecurityAuditLogDto> recentLogs = auditEventRepository.findTop10ByOrderByCreatedAtDesc()
                .stream()
                .map(this::toAuditDto)
                .toList();

        return new AdminDtos.PlatformAdminDashboardData(
                totalUsers,
                pendingHospitals,
                pendingDoctors,
                alertsCount,
                aiSessionsToday,
                recentLogs
        );
    }

    @Transactional(readOnly = true)
    public PaginatedResponse<AdminDtos.UserAccountSummaryDto> getUsers(
            String query,
            String roleParam,
            String statusParam,
            int page,
            int pageSize
    ) {
        UserRole role = parseRole(roleParam);
        UserStatus status = parseStatus(statusParam);
        PageRequest pageable = PageRequest.of(
                Math.max(page, 1) - 1,
                Math.min(Math.max(pageSize, 1), 50),
                Sort.by(Sort.Direction.DESC, "createdAt")
        );
        Page<User> result = userRepository.searchUsers(blankToNull(query), role, status, pageable);
        return PaginatedResponse.fromPage(result.map(this::toUserSummaryDto));
    }

    @Transactional
    public AdminDtos.UserAccountSummaryDto updateUserStatus(
            String userId,
            AdminDtos.UpdateUserStatusRequest request
    ) {
        if (request.status() != UserStatus.ACTIVE && request.status() != UserStatus.SUSPENDED) {
            throw new BadRequestException("Account status can only be set to ACTIVE or SUSPENDED.");
        }
        User target = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User account not found."));
        AuthenticatedUser actor = SecurityUtils.requireCurrentUser();
        if (target.getId().equals(actor.getUserId()) && request.status() == UserStatus.SUSPENDED) {
            throw new BadRequestException("You cannot suspend your own active platform administrator account.");
        }
        target.setAccountStatus(request.status());
        userRepository.save(target);

        auditService.recordEvent(
                actor.getUserId(),
                actor.getEmail(),
                UserRole.PLATFORM_ADMIN.name(),
                "USER_STATUS_UPDATED",
                "USER",
                target.getId(),
                request.status() == UserStatus.SUSPENDED ? "WARNING" : "INFO",
                "SUCCESS",
                "Status changed to " + request.status().name()
                        + (request.reason() != null && !request.reason().isBlank() ? ": " + request.reason().trim() : "")
        );
        return toUserSummaryDto(target);
    }

    @Transactional(readOnly = true)
    public List<AdminDtos.HospitalVerificationRequestDto> getHospitalVerifications(String statusParam) {
        VerificationStatus status = parseVerificationStatus(statusParam);
        List<Hospital> hospitals = status != null
                ? hospitalRepository.findByVerificationStatusOrderByCreatedAtDesc(status)
                : hospitalRepository.findAll(Sort.by(Sort.Direction.DESC, "createdAt"));
        return hospitals.stream().map(this::toHospitalVerificationDto).toList();
    }

    @Transactional
    public AdminDtos.HospitalVerificationRequestDto reviewHospitalVerification(
            String hospitalId,
            AdminDtos.VerificationReviewRequest request
    ) {
        if (request.decision() != VerificationStatus.VERIFIED && request.decision() != VerificationStatus.REJECTED) {
            throw new BadRequestException("Verification decision must be VERIFIED or REJECTED.");
        }
        Hospital hospital = hospitalRepository.findById(hospitalId)
                .orElseThrow(() -> new ResourceNotFoundException("Hospital verification record not found."));

        hospital.setVerificationStatus(request.decision());
        hospital.setReviewNotes(request.reviewNotes().trim());
        hospital.setReviewedAt(Instant.now());
        hospitalRepository.save(hospital);

        AuthenticatedUser actor = SecurityUtils.requireCurrentUser();
        auditService.recordEvent(
                actor.getUserId(),
                actor.getEmail(),
                UserRole.PLATFORM_ADMIN.name(),
                "HOSPITAL_VERIFICATION_" + request.decision().name(),
                "HOSPITAL",
                hospital.getId(),
                request.decision() == VerificationStatus.REJECTED ? "WARNING" : "INFO",
                "SUCCESS",
                request.reviewNotes().trim()
        );
        return toHospitalVerificationDto(hospital);
    }

    @Transactional(readOnly = true)
    public List<AdminDtos.DoctorVerificationRequestDto> getDoctorVerifications(String statusParam) {
        VerificationStatus status = parseVerificationStatus(statusParam);
        List<DoctorProfile> doctors = status != null
                ? doctorProfileRepository.findByVerificationStatusOrderByCreatedAtDesc(status)
                : doctorProfileRepository.findAll(Sort.by(Sort.Direction.DESC, "createdAt"));
        return doctors.stream().map(this::toDoctorVerificationDto).toList();
    }

    @Transactional
    public AdminDtos.DoctorVerificationRequestDto reviewDoctorVerification(
            String doctorId,
            AdminDtos.VerificationReviewRequest request
    ) {
        if (request.decision() != VerificationStatus.VERIFIED && request.decision() != VerificationStatus.REJECTED) {
            throw new BadRequestException("Verification decision must be VERIFIED or REJECTED.");
        }
        DoctorProfile doctor = doctorProfileRepository.findById(doctorId)
                .orElseThrow(() -> new ResourceNotFoundException("Doctor verification record not found."));

        doctor.setVerificationStatus(request.decision());
        doctor.setReviewNotes(request.reviewNotes().trim());
        doctor.setReviewedAt(Instant.now());
        doctorProfileRepository.save(doctor);

        User doctorUser = userRepository.findById(doctor.getUserId()).orElse(null);
        if (doctorUser != null) {
            doctorUser.setVerificationStatus(request.decision());
            if (request.decision() == VerificationStatus.VERIFIED) {
                doctorUser.setAccountStatus(UserStatus.ACTIVE);
            }
            userRepository.save(doctorUser);

            notificationService.notify(
                    doctorUser.getId(),
                    "Credential verification " + request.decision().name().toLowerCase(),
                    request.decision() == VerificationStatus.VERIFIED
                            ? "Your medical license credentials have been verified. Your profile is now active."
                            : "Your verification review requires attention: " + request.reviewNotes().trim(),
                    "VERIFICATION",
                    "/doctor/profile"
            );
        }

        AuthenticatedUser actor = SecurityUtils.requireCurrentUser();
        auditService.recordEvent(
                actor.getUserId(),
                actor.getEmail(),
                UserRole.PLATFORM_ADMIN.name(),
                "DOCTOR_VERIFICATION_" + request.decision().name(),
                "DOCTOR",
                doctor.getId(),
                request.decision() == VerificationStatus.REJECTED ? "WARNING" : "INFO",
                "SUCCESS",
                request.reviewNotes().trim()
        );
        return toDoctorVerificationDto(doctor);
    }

    @Transactional(readOnly = true)
    public List<AdminDtos.RolePermissionConfigDto> getRolesAndPermissions() {
        return rolePermissionRepository.findAll().stream()
                .map(this::toRolePermissionDto)
                .toList();
    }

    @Transactional
    public AdminDtos.RolePermissionConfigDto updateRolePermissions(
            String roleParam,
            AdminDtos.UpdateRolePermissionsRequest request
    ) {
        UserRole role = parseRole(roleParam);
        if (role == null) {
            throw new BadRequestException("Valid role identifier is required.");
        }
        RolePermission entity = rolePermissionRepository.findById(role)
                .orElseThrow(() -> new ResourceNotFoundException("Role permission configuration not found."));

        List<AdminDtos.PermissionItemDto> current = jsonHelper.toList(
                entity.getPermissionsJson(),
                new TypeReference<>() {}
        );
        Set<String> enabledSet = Set.copyOf(request.permissionKeys());
        List<AdminDtos.PermissionItemDto> updated = current.stream()
                .map(item -> new AdminDtos.PermissionItemDto(
                        item.key(),
                        item.label(),
                        item.category(),
                        enabledSet.contains(item.key())
                ))
                .toList();

        entity.setPermissionsJson(jsonHelper.toJson(updated));
        rolePermissionRepository.save(entity);

        AuthenticatedUser actor = SecurityUtils.requireCurrentUser();
        auditService.recordEvent(
                actor.getUserId(),
                actor.getEmail(),
                UserRole.PLATFORM_ADMIN.name(),
                "ROLE_PERMISSIONS_UPDATED",
                "ROLE_PERMISSION",
                role.name(),
                "WARNING",
                "SUCCESS",
                "Updated enabled permissions count=" + enabledSet.size()
        );
        return toRolePermissionDto(entity);
    }

    @Transactional(readOnly = true)
    public PaginatedResponse<AdminDtos.SecurityAuditLogDto> getSecurityAuditLogs(
            String query,
            String severity,
            String outcome,
            int page,
            int pageSize
    ) {
        PageRequest pageable = PageRequest.of(
                Math.max(page, 1) - 1,
                Math.min(Math.max(pageSize, 1), 100)
        );
        Page<AuditEvent> result = auditEventRepository.searchLogs(
                blankToNull(query),
                blankToNull(severity),
                blankToNull(outcome),
                pageable
        );
        return PaginatedResponse.fromPage(result.map(this::toAuditDto));
    }

    @Transactional(readOnly = true)
    public PaginatedResponse<AdminDtos.AiActivityLogDto> getAiActivityLogs(
            String featureType,
            Boolean emergencyOnly,
            Boolean unclearOnly,
            int page,
            int pageSize
    ) {
        PageRequest pageable = PageRequest.of(
                Math.max(page, 1) - 1,
                Math.min(Math.max(pageSize, 1), 100)
        );
        Page<AiActivityEvent> result = aiActivityEventRepository.searchLogs(
                blankToNull(featureType),
                emergencyOnly,
                unclearOnly,
                pageable
        );
        return PaginatedResponse.fromPage(result.map(this::toAiLogDto));
    }

    @Transactional(readOnly = true)
    public AdminDtos.PlatformSettingsDto getPlatformSettings() {
        PlatformSettings settings = getOrCreatePlatformSettings();
        return toPlatformSettingsDto(settings);
    }

    @Transactional
    public void updatePlatformSettings(AdminDtos.PlatformSettingsDto request) {
        PlatformSettings settings = getOrCreatePlatformSettings();
        settings.setSymptomAssistantEnabled(request.symptomAssistantEnabled());
        settings.setReportAnalyzerEnabled(request.reportAnalyzerEnabled());
        settings.setRequireDoctorVerificationBeforeBooking(request.requireDoctorVerificationBeforeBooking());
        settings.setRequireHospitalVerificationBeforeListing(request.requireHospitalVerificationBeforeListing());
        settings.setMaxReportUploadSizeMb(request.maxReportUploadSizeMb());
        settings.setAuditRetentionDays(request.auditRetentionDays());
        settings.setMaintenanceMode(request.maintenanceMode());
        settings.setEmergencyBannerText(request.emergencyBannerText());
        platformSettingsRepository.save(settings);

        AuthenticatedUser actor = SecurityUtils.requireCurrentUser();
        auditService.recordEvent(
                actor.getUserId(),
                actor.getEmail(),
                UserRole.PLATFORM_ADMIN.name(),
                "PLATFORM_SETTINGS_UPDATED",
                "PLATFORM_SETTINGS",
                "1",
                request.maintenanceMode() ? "WARNING" : "INFO",
                "SUCCESS",
                "Updated platform governance settings"
        );
    }

    private PlatformSettings getOrCreatePlatformSettings() {
        return platformSettingsRepository.findById(1).orElseGet(() -> {
            PlatformSettings created = new PlatformSettings();
            created.setId(1);
            return platformSettingsRepository.save(created);
        });
    }

    private AdminDtos.UserAccountSummaryDto toUserSummaryDto(User user) {
        return new AdminDtos.UserAccountSummaryDto(
                user.getId(),
                user.getFullName(),
                user.getEmail(),
                user.getRole(),
                user.getAccountStatus(),
                user.getVerificationStatus(),
                user.getCreatedAt(),
                user.getLastLoginAt()
        );
    }

    private AdminDtos.HospitalVerificationRequestDto toHospitalVerificationDto(Hospital hospital) {
        return new AdminDtos.HospitalVerificationRequestDto(
                hospital.getId(),
                hospital.getId(),
                hospital.getName(),
                hospital.getCity(),
                hospital.getState(),
                hospital.getAccreditationNumber(),
                hospital.getSubmittedByEmail() != null ? hospital.getSubmittedByEmail() : hospital.getEmail(),
                jsonHelper.toStringList(hospital.getDocumentUrlsJson()),
                hospital.getVerificationStatus(),
                hospital.getReviewNotes(),
                hospital.getCreatedAt(),
                hospital.getReviewedAt()
        );
    }

    private AdminDtos.DoctorVerificationRequestDto toDoctorVerificationDto(DoctorProfile doc) {
        User user = userRepository.findById(doc.getUserId()).orElse(null);
        DoctorHospital affiliation = doctorHospitalRepository
                .findFirstByDoctorIdAndActiveTrueOrderByPrimaryDesc(doc.getId())
                .orElse(null);
        String hospitalName = affiliation != null
                ? hospitalRepository.findById(affiliation.getHospitalId()).map(Hospital::getName).orElse(doc.getRequestedHospitalName())
                : doc.getRequestedHospitalName();

        return new AdminDtos.DoctorVerificationRequestDto(
                doc.getId(),
                doc.getId(),
                user != null ? user.getFullName() : "Doctor",
                user != null ? user.getEmail() : "",
                doc.getSpecialty(),
                doc.getMedicalLicenseNumber(),
                doc.getLicensingAuthority(),
                hospitalName,
                jsonHelper.toStringList(doc.getDocumentUrlsJson()),
                doc.getVerificationStatus(),
                doc.getReviewNotes(),
                doc.getCreatedAt(),
                doc.getReviewedAt()
        );
    }

    private AdminDtos.RolePermissionConfigDto toRolePermissionDto(RolePermission entity) {
        List<AdminDtos.PermissionItemDto> items = jsonHelper.toList(
                entity.getPermissionsJson(),
                new TypeReference<>() {}
        );
        return new AdminDtos.RolePermissionConfigDto(
                entity.getRoleName(),
                entity.getDescription(),
                items,
                entity.getUpdatedAt()
        );
    }

    private AdminDtos.SecurityAuditLogDto toAuditDto(AuditEvent event) {
        return new AdminDtos.SecurityAuditLogDto(
                event.getId(),
                event.getCreatedAt(),
                event.getActorId(),
                event.getActorEmail(),
                event.getActorRole(),
                event.getAction(),
                event.getResourceType(),
                event.getResourceId(),
                event.getIpAddress(),
                event.getSeverity(),
                event.getOutcome(),
                event.getDetails()
        );
    }

    private AdminDtos.AiActivityLogDto toAiLogDto(AiActivityEvent entry) {
        return new AdminDtos.AiActivityLogDto(
                entry.getId(),
                entry.getCreatedAt(),
                entry.getSessionId(),
                entry.getFeatureType(),
                entry.getUserRole(),
                entry.getUrgencyOrStatus(),
                entry.isEmergencyFlagged(),
                entry.isUnclearDataFlagged(),
                entry.getLatencyMs(),
                entry.getModelVersion(),
                entry.isDisclaimerDisplayed()
        );
    }

    private AdminDtos.PlatformSettingsDto toPlatformSettingsDto(PlatformSettings s) {
        return new AdminDtos.PlatformSettingsDto(
                s.isSymptomAssistantEnabled(),
                s.isReportAnalyzerEnabled(),
                s.isRequireDoctorVerificationBeforeBooking(),
                s.isRequireHospitalVerificationBeforeListing(),
                s.getMaxReportUploadSizeMb(),
                s.getAuditRetentionDays(),
                s.isMaintenanceMode(),
                s.getEmergencyBannerText()
        );
    }

    private UserRole parseRole(String value) {
        if (value == null || value.isBlank() || "ALL".equalsIgnoreCase(value)) {
            return null;
        }
        try {
            return UserRole.valueOf(value.trim().toUpperCase());
        } catch (IllegalArgumentException ex) {
            throw new BadRequestException("Unknown user role filter: " + value);
        }
    }

    private UserStatus parseStatus(String value) {
        if (value == null || value.isBlank() || "ALL".equalsIgnoreCase(value)) {
            return null;
        }
        try {
            return UserStatus.valueOf(value.trim().toUpperCase());
        } catch (IllegalArgumentException ex) {
            throw new BadRequestException("Unknown user status filter: " + value);
        }
    }

    private VerificationStatus parseVerificationStatus(String value) {
        if (value == null || value.isBlank() || "ALL".equalsIgnoreCase(value)) {
            return null;
        }
        try {
            return VerificationStatus.valueOf(value.trim().toUpperCase());
        } catch (IllegalArgumentException ex) {
            throw new BadRequestException("Unknown verification status filter: " + value);
        }
    }

    private String blankToNull(String value) {
        return (value == null || value.isBlank()) ? null : value.trim();
    }
}
