import { apiRequest, buildQueryString, uploadMultipart } from './client';
import type {
  MedicalReport,
  SymptomAssessmentInput,
  SymptomAssessmentResult,
  SymptomSessionSummary,
} from '@/types/ai';
import type { NotificationItem } from '@/types/admin';
import type { ApiMessageResponse, PaginatedResponse } from '@/types/common';
import type {
  Appointment,
  CreateAppointmentRequest,
  PatientHealthProfile,
} from '@/types/healthcare';

export interface PatientAccountSettings {
  fullName: string;
  email: string;
  phone: string;
  emailNotifications: boolean;
  appointmentReminders: boolean;
  aiReportAlerts: boolean;
  shareReportsWithBookedDoctors: boolean;
}

export interface PatientDashboardData {
  upcomingAppointment: Appointment | null;
  recentReports: MedicalReport[];
  recentAssessments: SymptomSessionSummary[];
  unreadNotificationsCount: number;
  profileCompletionPercentage: number;
}

export const patientService = {
  getDashboard(): Promise<PatientDashboardData> {
    return apiRequest<PatientDashboardData>('/patient/dashboard');
  },

  getHealthProfile(): Promise<PatientHealthProfile> {
    return apiRequest<PatientHealthProfile>('/patient/health-profile');
  },

  updateHealthProfile(payload: Omit<PatientHealthProfile, 'patientId' | 'completionPercentage' | 'updatedAt'>): Promise<PatientHealthProfile> {
    return apiRequest<PatientHealthProfile>('/patient/health-profile', {
      method: 'PUT',
      body: payload,
    });
  },

  submitSymptomAssessment(payload: SymptomAssessmentInput): Promise<SymptomAssessmentResult> {
    return apiRequest<SymptomAssessmentResult>('/patient/ai/symptom-assessments', {
      method: 'POST',
      body: payload,
    });
  },

  getSymptomSessions(): Promise<SymptomSessionSummary[]> {
    return apiRequest<SymptomSessionSummary[]>('/patient/ai/symptom-assessments');
  },

  getSymptomSessionDetail(sessionId: string): Promise<SymptomAssessmentResult> {
    return apiRequest<SymptomAssessmentResult>(
      `/patient/ai/symptom-assessments/${encodeURIComponent(sessionId)}`,
    );
  },

  uploadAndAnalyzeReport(
    file: File,
    reportType: string | undefined,
    onProgress?: (percent: number) => void,
    aiConsentGranted?: boolean,
  ): Promise<MedicalReport> {
    const formData = new FormData();
    formData.append('file', file);
    if (reportType) {
      formData.append('reportType', reportType);
    }
    formData.append('aiConsentGranted', String(Boolean(aiConsentGranted)));
    return uploadMultipart<MedicalReport>('/patient/reports/analyze', formData, onProgress);
  },

  getReports(params?: { query?: string; status?: string; page?: number; pageSize?: number }): Promise<PaginatedResponse<MedicalReport>> {
    return apiRequest<PaginatedResponse<MedicalReport>>(
      `/patient/reports${buildQueryString(params)}`,
    );
  },

  getReportById(reportId: string): Promise<MedicalReport> {
    return apiRequest<MedicalReport>(`/patient/reports/${encodeURIComponent(reportId)}`);
  },

  deleteReport(reportId: string): Promise<ApiMessageResponse> {
    return apiRequest<ApiMessageResponse>(`/patient/reports/${encodeURIComponent(reportId)}`, {
      method: 'DELETE',
    });
  },

  bookAppointment(payload: CreateAppointmentRequest): Promise<Appointment> {
    return apiRequest<Appointment>('/patient/appointments', {
      method: 'POST',
      body: payload,
    });
  },

  getAppointments(params?: { status?: string; scope?: 'UPCOMING' | 'PAST' | 'CANCELLED' | 'ALL' }): Promise<Appointment[]> {
    return apiRequest<Appointment[]>(`/patient/appointments${buildQueryString(params)}`);
  },

  getAppointmentById(appointmentId: string): Promise<Appointment> {
    return apiRequest<Appointment>(`/patient/appointments/${encodeURIComponent(appointmentId)}`);
  },

  cancelAppointment(appointmentId: string, reason: string): Promise<Appointment> {
    return apiRequest<Appointment>(
      `/patient/appointments/${encodeURIComponent(appointmentId)}/cancel`,
      {
        method: 'POST',
        body: { reason },
      },
    );
  },

  rescheduleAppointment(appointmentId: string, scheduledAt: string): Promise<Appointment> {
    return apiRequest<Appointment>(
      `/patient/appointments/${encodeURIComponent(appointmentId)}/reschedule`,
      {
        method: 'POST',
        body: { scheduledAt },
      },
    );
  },

  getNotifications(unreadOnly?: boolean): Promise<NotificationItem[]> {
    return apiRequest<NotificationItem[]>(
      `/patient/notifications${buildQueryString({ unreadOnly })}`,
    );
  },

  markNotificationRead(notificationId: string): Promise<void> {
    return apiRequest<void>(`/patient/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'PATCH',
    });
  },

  markAllNotificationsRead(): Promise<void> {
    return apiRequest<void>('/patient/notifications/read-all', { method: 'POST' });
  },

  getSettings(): Promise<PatientAccountSettings> {
    return apiRequest<PatientAccountSettings>('/patient/settings');
  },

  updateSettings(payload: PatientAccountSettings): Promise<PatientAccountSettings> {
    return apiRequest<PatientAccountSettings>('/patient/settings', {
      method: 'PUT',
      body: payload,
    });
  },
};
