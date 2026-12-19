package com.medibridge.user;

import com.medibridge.common.ApiMessageResponse;
import com.medibridge.common.PaginatedResponse;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/admin")
public class AdminController {

    private final AdminService adminService;

    public AdminController(AdminService adminService) {
        this.adminService = adminService;
    }

    @GetMapping("/dashboard")
    public AdminDtos.PlatformAdminDashboardData getDashboard() {
        return adminService.getDashboard();
    }

    @GetMapping("/users")
    public PaginatedResponse<AdminDtos.UserAccountSummaryDto> getUsers(
            @RequestParam(required = false) String query,
            @RequestParam(required = false) String role,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int pageSize
    ) {
        return adminService.getUsers(query, role, status, page, pageSize);
    }

    @PatchMapping("/users/{userId}/status")
    public AdminDtos.UserAccountSummaryDto updateUserStatus(
            @PathVariable String userId,
            @Valid @RequestBody AdminDtos.UpdateUserStatusRequest request
    ) {
        return adminService.updateUserStatus(userId, request);
    }

    @GetMapping("/verifications/hospitals")
    public List<AdminDtos.HospitalVerificationRequestDto> getHospitalVerifications(
            @RequestParam(required = false) String status
    ) {
        return adminService.getHospitalVerifications(status);
    }

    @PostMapping("/verifications/hospitals/{requestId}/review")
    public AdminDtos.HospitalVerificationRequestDto reviewHospitalVerification(
            @PathVariable String requestId,
            @Valid @RequestBody AdminDtos.VerificationReviewRequest request
    ) {
        return adminService.reviewHospitalVerification(requestId, request);
    }

    @GetMapping("/verifications/doctors")
    public List<AdminDtos.DoctorVerificationRequestDto> getDoctorVerifications(
            @RequestParam(required = false) String status
    ) {
        return adminService.getDoctorVerifications(status);
    }

    @PostMapping("/verifications/doctors/{requestId}/review")
    public AdminDtos.DoctorVerificationRequestDto reviewDoctorVerification(
            @PathVariable String requestId,
            @Valid @RequestBody AdminDtos.VerificationReviewRequest request
    ) {
        return adminService.reviewDoctorVerification(requestId, request);
    }

    @GetMapping("/roles")
    public List<AdminDtos.RolePermissionConfigDto> getRolesAndPermissions() {
        return adminService.getRolesAndPermissions();
    }

    @PutMapping("/roles/{role}")
    public AdminDtos.RolePermissionConfigDto updateRolePermissions(
            @PathVariable String role,
            @Valid @RequestBody AdminDtos.UpdateRolePermissionsRequest request
    ) {
        return adminService.updateRolePermissions(role, request);
    }

    @GetMapping("/audit-logs")
    public PaginatedResponse<AdminDtos.SecurityAuditLogDto> getSecurityAuditLogs(
            @RequestParam(required = false) String query,
            @RequestParam(required = false) String severity,
            @RequestParam(required = false) String outcome,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int pageSize
    ) {
        return adminService.getSecurityAuditLogs(query, severity, outcome, page, pageSize);
    }

    @GetMapping("/ai-activity")
    public PaginatedResponse<AdminDtos.AiActivityLogDto> getAiActivityLogs(
            @RequestParam(required = false) String featureType,
            @RequestParam(required = false) Boolean emergencyOnly,
            @RequestParam(required = false) Boolean unclearOnly,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int pageSize
    ) {
        return adminService.getAiActivityLogs(featureType, emergencyOnly, unclearOnly, page, pageSize);
    }

    @GetMapping("/settings")
    public AdminDtos.PlatformSettingsDto getPlatformSettings() {
        return adminService.getPlatformSettings();
    }

    @PutMapping("/settings")
    public ApiMessageResponse updatePlatformSettings(
            @Valid @RequestBody AdminDtos.PlatformSettingsDto request
    ) {
        adminService.updatePlatformSettings(request);
        return ApiMessageResponse.of("Platform settings updated.");
    }
}
