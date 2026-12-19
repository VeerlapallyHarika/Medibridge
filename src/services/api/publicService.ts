import { apiRequest, buildQueryString } from './client';
import type { ApiMessageResponse, PaginatedResponse } from '@/types/common';
import type { Doctor, Hospital, TimeSlotOption } from '@/types/healthcare';

export interface HospitalSearchParams {
  query?: string;
  city?: string;
  specialty?: string;
  type?: string;
  emergencyAvailable?: boolean;
  verifiedOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export interface DoctorSearchParams {
  query?: string;
  specialty?: string;
  city?: string;
  hospitalId?: string;
  mode?: string;
  acceptingNewPatients?: boolean;
  page?: number;
  pageSize?: number;
}

export interface ContactInquiryPayload {
  fullName: string;
  email: string;
  organization?: string;
  topic: 'PATIENT_SUPPORT' | 'DOCTOR_ONBOARDING' | 'HOSPITAL_PARTNERSHIP' | 'SECURITY_PRIVACY' | 'OTHER';
  message: string;
}

export const publicService = {
  searchHospitals(params?: HospitalSearchParams): Promise<PaginatedResponse<Hospital>> {
    return apiRequest<PaginatedResponse<Hospital>>(
      `/public/hospitals${buildQueryString(params as Record<string, string | number | boolean | undefined>)}`,
      { skipAuth: true },
    );
  },

  getHospitalById(hospitalId: string): Promise<Hospital> {
    return apiRequest<Hospital>(`/public/hospitals/${encodeURIComponent(hospitalId)}`, {
      skipAuth: true,
    });
  },

  searchDoctors(params?: DoctorSearchParams): Promise<PaginatedResponse<Doctor>> {
    return apiRequest<PaginatedResponse<Doctor>>(
      `/public/doctors${buildQueryString(params as Record<string, string | number | boolean | undefined>)}`,
      { skipAuth: true },
    );
  },

  getDoctorById(doctorId: string): Promise<Doctor> {
    return apiRequest<Doctor>(`/public/doctors/${encodeURIComponent(doctorId)}`, {
      skipAuth: true,
    });
  },

  getDoctorAvailableSlots(doctorId: string, date: string, mode?: string): Promise<TimeSlotOption[]> {
    return apiRequest<TimeSlotOption[]>(
      `/public/doctors/${encodeURIComponent(doctorId)}/slots${buildQueryString({ date, mode })}`,
    );
  },

  submitContactInquiry(payload: ContactInquiryPayload): Promise<ApiMessageResponse> {
    return apiRequest<ApiMessageResponse>('/public/contact', {
      method: 'POST',
      body: payload,
      skipAuth: true,
    });
  },
};
