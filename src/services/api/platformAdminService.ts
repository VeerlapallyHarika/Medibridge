import { apiRequest, buildQueryString } from './client';
import type {
  AiActivityLog,
  DoctorVerificationRequest,
  HospitalVerificationRequest,
  PlatformSettings,
  RolePermissionConfig,
  SecurityAuditLog,
  UserAccountSummary,
} from '@/types/admin';
import type { ApiMessageResponse, PaginatedResponse } from '@/types/common';

export interface PlatformAdminDashboardData {
  totalUsersCount: number;
  pendingHospitalVerificationsCount: number;
  pendingDoctorVerificationsCount: number;
  securityAlertsCount: number;
  aiSessionsTodayCount: number;
  recentAuditLogs: SecurityAuditLog[];
}

export const platformAdminService = {
  getDashboard(): Promise<PlatformAdminDashboardData> {
    return apiRequest<PlatformAdminDashboardData>('/admin/dashboard');
  },

  getUsers(params?: {
    query?: string;
    role?: string;
    status?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedResponse<UserAccountSummary>> {
    return apiRequest<PaginatedResponse<UserAccountSummary>>(
      `/admin/users${buildQueryString(params)}`,
    );
  },

  updateUserStatus(
    userId: string,
    status: 'ACTIVE' | 'SUSPENDED',
    reason?: string,
  ): Promise<UserAccountSummary> {
    return apiRequest<UserAccountSummary>(`/admin/users/${encodeURIComponent(userId)}/status`, {
      method: 'PATCH',
      body: { status, reason },
    });
  },

  getHospitalVerifications(status?: string): Promise<HospitalVerificationRequest[]> {
    return apiRequest<HospitalVerificationRequest[]>(
      `/admin/verifications/hospitals${buildQueryString({ status })}`,
    );
  },

  reviewHospitalVerification(
    requestId: string,
    decision: 'VERIFIED' | 'REJECTED',
    reviewNotes: string,
  ): Promise<HospitalVerificationRequest> {
    return apiRequest<HospitalVerificationRequest>(
      `/admin/verifications/hospitals/${encodeURIComponent(requestId)}/review`,
      {
        method: 'POST',
        body: { decision, reviewNotes },
      },
    );
  },

  getDoctorVerifications(status?: string): Promise<DoctorVerificationRequest[]> {
    return apiRequest<DoctorVerificationRequest[]>(
      `/admin/verifications/doctors${buildQueryString({ status })}`,
    );
  },

  reviewDoctorVerification(
    requestId: string,
    decision: 'VERIFIED' | 'REJECTED',
    reviewNotes: string,
  ): Promise<DoctorVerificationRequest> {
    return apiRequest<DoctorVerificationRequest>(
      `/admin/verifications/doctors/${encodeURIComponent(requestId)}/review`,
      {
        method: 'POST',
        body: { decision, reviewNotes },
      },
    );
  },

  getRolesAndPermissions(): Promise<RolePermissionConfig[]> {
    return apiRequest<RolePermissionConfig[]>('/admin/roles');
  },

  updateRolePermissions(
    role: string,
    permissionKeys: string[],
  ): Promise<RolePermissionConfig> {
    return apiRequest<RolePermissionConfig>(`/admin/roles/${encodeURIComponent(role)}`, {
      method: 'PUT',
      body: { permissionKeys },
    });
  },

  getSecurityAuditLogs(params?: {
    query?: string;
    severity?: string;
    outcome?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedResponse<SecurityAuditLog>> {
    return apiRequest<PaginatedResponse<SecurityAuditLog>>(
      `/admin/audit-logs${buildQueryString(params)}`,
    );
  },

  getAiActivityLogs(params?: {
    featureType?: string;
    emergencyOnly?: boolean;
    unclearOnly?: boolean;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedResponse<AiActivityLog>> {
    return apiRequest<PaginatedResponse<AiActivityLog>>(
      `/admin/ai-activity${buildQueryString(params)}`,
    );
  },

  getPlatformSettings(): Promise<PlatformSettings> {
    return apiRequest<PlatformSettings>('/admin/settings');
  },

  updatePlatformSettings(payload: PlatformSettings): Promise<ApiMessageResponse> {
    return apiRequest<ApiMessageResponse>('/admin/settings', {
      method: 'PUT',
      body: payload,
    });
  },
};
