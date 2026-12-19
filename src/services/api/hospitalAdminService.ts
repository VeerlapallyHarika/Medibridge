import { apiRequest, buildQueryString } from './client';
import type { HospitalSettings } from '@/types/admin';
import type { ApiMessageResponse } from '@/types/common';
import type {
  Appointment,
  Doctor,
  DoctorAvailabilityRule,
  Hospital,
  HospitalDepartment,
} from '@/types/healthcare';

export interface HospitalDashboardData {
  hospital: Hospital;
  departmentsCount: number;
  activeDoctorsCount: number;
  todayAppointmentsCount: number;
  pendingAppointmentsCount: number;
  recentAppointments: Appointment[];
}

export interface HospitalDoctorInvitePayload {
  email: string;
  fullName: string;
  specialty: string;
  departmentId?: string;
  medicalLicenseNumber: string;
}

export const hospitalAdminService = {
  getDashboard(): Promise<HospitalDashboardData> {
    return apiRequest<HospitalDashboardData>('/hospital-admin/dashboard');
  },

  getHospitalProfile(): Promise<Hospital> {
    return apiRequest<Hospital>('/hospital-admin/profile');
  },

  updateHospitalProfile(payload: Partial<Hospital>): Promise<Hospital> {
    return apiRequest<Hospital>('/hospital-admin/profile', {
      method: 'PUT',
      body: payload,
    });
  },

  getDepartments(): Promise<HospitalDepartment[]> {
    return apiRequest<HospitalDepartment[]>('/hospital-admin/departments');
  },

  saveDepartment(
    payload: Omit<HospitalDepartment, 'id' | 'hospitalId'> & { id?: string },
  ): Promise<HospitalDepartment> {
    return apiRequest<HospitalDepartment>(
      payload.id
        ? `/hospital-admin/departments/${encodeURIComponent(payload.id)}`
        : '/hospital-admin/departments',
      {
        method: payload.id ? 'PUT' : 'POST',
        body: payload,
      },
    );
  },

  deleteDepartment(departmentId: string): Promise<void> {
    return apiRequest<void>(`/hospital-admin/departments/${encodeURIComponent(departmentId)}`, {
      method: 'DELETE',
    });
  },

  getDoctors(params?: { query?: string; departmentId?: string }): Promise<Doctor[]> {
    return apiRequest<Doctor[]>(`/hospital-admin/doctors${buildQueryString(params)}`);
  },

  inviteDoctor(payload: HospitalDoctorInvitePayload): Promise<ApiMessageResponse> {
    return apiRequest<ApiMessageResponse>('/hospital-admin/doctors/invite', {
      method: 'POST',
      body: payload,
    });
  },

  updateDoctorAffiliation(
    doctorId: string,
    payload: { departmentId?: string; active?: boolean },
  ): Promise<Doctor> {
    return apiRequest<Doctor>(`/hospital-admin/doctors/${encodeURIComponent(doctorId)}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  getDoctorAvailability(doctorId?: string): Promise<DoctorAvailabilityRule[]> {
    return apiRequest<DoctorAvailabilityRule[]>(
      `/hospital-admin/availability${buildQueryString({ doctorId })}`,
    );
  },

  getAppointments(params?: {
    status?: string;
    departmentId?: string;
    doctorId?: string;
    date?: string;
  }): Promise<Appointment[]> {
    return apiRequest<Appointment[]>(
      `/hospital-admin/appointments${buildQueryString(params)}`,
    );
  },

  updateAppointmentStatus(
    appointmentId: string,
    status: 'CONFIRMED' | 'CANCELLED' | 'COMPLETED',
    reason?: string,
  ): Promise<Appointment> {
    return apiRequest<Appointment>(
      `/hospital-admin/appointments/${encodeURIComponent(appointmentId)}/status`,
      {
        method: 'PATCH',
        body: { status, reason },
      },
    );
  },

  getSettings(): Promise<HospitalSettings> {
    return apiRequest<HospitalSettings>('/hospital-admin/settings');
  },

  updateSettings(payload: HospitalSettings): Promise<HospitalSettings> {
    return apiRequest<HospitalSettings>('/hospital-admin/settings', {
      method: 'PUT',
      body: payload,
    });
  },
};
