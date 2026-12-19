import { apiRequest, buildQueryString } from './client';
import type { MedicalReport } from '@/types/ai';
import type { NotificationItem } from '@/types/admin';
import type { ApiMessageResponse } from '@/types/common';
import type {
  Appointment,
  AuthorizedPatientSummary,
  AvailabilityException,
  ConsultationNote,
  Doctor,
  DoctorAvailabilityRule,
  PatientHealthProfile,
} from '@/types/healthcare';

export interface DoctorDashboardData {
  profile: Doctor;
  todayAppointments: Appointment[];
  pendingRequestsCount: number;
  unreadNotificationsCount: number;
}

export interface DoctorSettings {
  emailNotifications: boolean;
  newRequestAlerts: boolean;
  cancellationAlerts: boolean;
  defaultAppointmentDurationMinutes: number;
  autoAcceptReturningPatients: boolean;
}

export interface AuthorizedPatientDetailResponse {
  summary: AuthorizedPatientSummary;
  healthProfile: PatientHealthProfile | null;
  sharedReports: MedicalReport[];
  recentAppointments: Appointment[];
  consultationNotes: ConsultationNote[];
}

export const doctorService = {
  getDashboard(): Promise<DoctorDashboardData> {
    return apiRequest<DoctorDashboardData>('/doctor/dashboard');
  },

  getProfile(): Promise<Doctor> {
    return apiRequest<Doctor>('/doctor/profile');
  },

  updateProfile(payload: Partial<Doctor>): Promise<Doctor> {
    return apiRequest<Doctor>('/doctor/profile', {
      method: 'PUT',
      body: payload,
    });
  },

  getAvailabilityRules(): Promise<DoctorAvailabilityRule[]> {
    return apiRequest<DoctorAvailabilityRule[]>('/doctor/availability/rules');
  },

  saveAvailabilityRule(
    payload: Omit<DoctorAvailabilityRule, 'id' | 'doctorId'> & { id?: string },
  ): Promise<DoctorAvailabilityRule> {
    return apiRequest<DoctorAvailabilityRule>('/doctor/availability/rules', {
      method: payload.id ? 'PUT' : 'POST',
      body: payload,
    });
  },

  deleteAvailabilityRule(ruleId: string): Promise<void> {
    return apiRequest<void>(`/doctor/availability/rules/${encodeURIComponent(ruleId)}`, {
      method: 'DELETE',
    });
  },

  getAvailabilityExceptions(): Promise<AvailabilityException[]> {
    return apiRequest<AvailabilityException[]>('/doctor/availability/exceptions');
  },

  createAvailabilityException(
    payload: Omit<AvailabilityException, 'id' | 'doctorId'>,
  ): Promise<AvailabilityException> {
    return apiRequest<AvailabilityException>('/doctor/availability/exceptions', {
      method: 'POST',
      body: payload,
    });
  },

  deleteAvailabilityException(exceptionId: string): Promise<void> {
    return apiRequest<void>(`/doctor/availability/exceptions/${encodeURIComponent(exceptionId)}`, {
      method: 'DELETE',
    });
  },

  getAppointmentRequests(): Promise<Appointment[]> {
    return apiRequest<Appointment[]>('/doctor/appointments/requests');
  },

  respondToAppointmentRequest(
    appointmentId: string,
    decision: 'APPROVE' | 'DECLINE',
    reason?: string,
  ): Promise<Appointment> {
    return apiRequest<Appointment>(
      `/doctor/appointments/${encodeURIComponent(appointmentId)}/decision`,
      {
        method: 'POST',
        body: { decision, reason },
      },
    );
  },

  getAppointments(params?: { status?: string; date?: string }): Promise<Appointment[]> {
    return apiRequest<Appointment[]>(`/doctor/appointments${buildQueryString(params)}`);
  },

  updateAppointmentStatus(
    appointmentId: string,
    status: 'COMPLETED' | 'NO_SHOW' | 'CANCELLED',
    reason?: string,
  ): Promise<Appointment> {
    return apiRequest<Appointment>(
      `/doctor/appointments/${encodeURIComponent(appointmentId)}/status`,
      {
        method: 'PATCH',
        body: { status, reason },
      },
    );
  },

  getAuthorizedPatients(query?: string): Promise<AuthorizedPatientSummary[]> {
    return apiRequest<AuthorizedPatientSummary[]>(
      `/doctor/patients${buildQueryString({ query })}`,
    );
  },

  getAuthorizedPatientDetail(patientId: string): Promise<AuthorizedPatientDetailResponse> {
    return apiRequest<AuthorizedPatientDetailResponse>(
      `/doctor/patients/${encodeURIComponent(patientId)}`,
    );
  },

  getConsultationNotes(appointmentId?: string): Promise<ConsultationNote[]> {
    return apiRequest<ConsultationNote[]>(
      `/doctor/consultation-notes${buildQueryString({ appointmentId })}`,
    );
  },

  saveConsultationNote(
    payload: Omit<ConsultationNote, 'id' | 'doctorId' | 'doctorName' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ): Promise<ConsultationNote> {
    return apiRequest<ConsultationNote>('/doctor/consultation-notes', {
      method: payload.id ? 'PUT' : 'POST',
      body: payload,
    });
  },

  getNotifications(unreadOnly?: boolean): Promise<NotificationItem[]> {
    return apiRequest<NotificationItem[]>(
      `/doctor/notifications${buildQueryString({ unreadOnly })}`,
    );
  },

  markNotificationRead(notificationId: string): Promise<void> {
    return apiRequest<void>(`/doctor/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'PATCH',
    });
  },

  markAllNotificationsRead(): Promise<void> {
    return apiRequest<void>('/doctor/notifications/read-all', { method: 'POST' });
  },

  getSettings(): Promise<DoctorSettings> {
    return apiRequest<DoctorSettings>('/doctor/settings');
  },

  updateSettings(payload: DoctorSettings): Promise<ApiMessageResponse> {
    return apiRequest<ApiMessageResponse>('/doctor/settings', {
      method: 'PUT',
      body: payload,
    });
  },
};
