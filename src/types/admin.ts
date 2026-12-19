import type { UserRole, VerificationStatus } from './auth';

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  category: 'APPOINTMENT' | 'REPORT' | 'AI_TRIAGE' | 'VERIFICATION' | 'SECURITY' | 'SYSTEM';
  read: boolean;
  actionUrl?: string;
  createdAt: string;
}

export interface UserAccountSummary {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  status: 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION';
  verificationStatus?: VerificationStatus;
  createdAt: string;
  lastLoginAt?: string;
}

export interface HospitalVerificationRequest {
  id: string;
  hospitalId: string;
  hospitalName: string;
  city: string;
  state: string;
  accreditationNumber: string;
  submittedByEmail: string;
  documentUrls: string[];
  status: VerificationStatus;
  reviewNotes?: string;
  submittedAt: string;
  reviewedAt?: string;
}

export interface DoctorVerificationRequest {
  id: string;
  doctorId: string;
  doctorName: string;
  email: string;
  specialty: string;
  medicalLicenseNumber: string;
  licensingAuthority: string;
  hospitalName?: string;
  documentUrls: string[];
  status: VerificationStatus;
  reviewNotes?: string;
  submittedAt: string;
  reviewedAt?: string;
}

export interface RolePermissionConfig {
  role: UserRole;
  description: string;
  permissions: {
    key: string;
    label: string;
    category: string;
    enabled: boolean;
  }[];
  updatedAt?: string;
}

export interface SecurityAuditLog {
  id: string;
  timestamp: string;
  actorId: string;
  actorEmail: string;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  resourceType: string;
  resourceId?: string;
  ipAddress?: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  outcome: 'SUCCESS' | 'FAILURE' | 'DENIED';
  details?: string;
}

export interface AiActivityLog {
  id: string;
  timestamp: string;
  sessionId: string;
  featureType: 'SYMPTOM_ASSISTANT' | 'REPORT_ANALYZER';
  userRole: UserRole;
  urgencyOrStatus: string;
  emergencyFlagged: boolean;
  unclearDataFlagged: boolean;
  latencyMs?: number;
  modelVersion?: string;
  disclaimerDisplayed: boolean;
}

export interface PlatformSettings {
  symptomAssistantEnabled: boolean;
  reportAnalyzerEnabled: boolean;
  requireDoctorVerificationBeforeBooking: boolean;
  requireHospitalVerificationBeforeListing: boolean;
  maxReportUploadSizeMb: number;
  auditRetentionDays: number;
  maintenanceMode: boolean;
  emergencyBannerText?: string;
}

export interface HospitalSettings {
  autoConfirmAppointments: boolean;
  allowTelehealth: boolean;
  defaultSlotDurationMinutes: number;
  cancellationWindowHours: number;
  notifyOnNewAppointmentRequest: boolean;
}
