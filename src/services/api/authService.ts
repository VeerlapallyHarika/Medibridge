import { apiRequest, clearStoredTokens, setStoredTokens } from './client';
import type {
  AuthSessionResponse,
  AuthUser,
  ChangePasswordRequest,
  DoctorRegistrationRequest,
  ForgotPasswordRequest,
  LoginRequest,
  PatientRegistrationRequest,
  ResetPasswordRequest,
} from '@/types/auth';
import type { ApiMessageResponse } from '@/types/common';

export const authService = {
  async login(payload: LoginRequest): Promise<AuthSessionResponse> {
    const session = await apiRequest<AuthSessionResponse>('/auth/login', {
      method: 'POST',
      body: payload,
      skipAuth: true,
    });
    setStoredTokens(session.accessToken, session.refreshToken, Boolean(payload.rememberMe));
    return session;
  },

  registerPatient(payload: PatientRegistrationRequest): Promise<ApiMessageResponse> {
    return apiRequest<ApiMessageResponse>('/auth/register/patient', {
      method: 'POST',
      body: payload,
      skipAuth: true,
    });
  },

  registerDoctor(payload: DoctorRegistrationRequest): Promise<ApiMessageResponse> {
    return apiRequest<ApiMessageResponse>('/auth/register/doctor', {
      method: 'POST',
      body: payload,
      skipAuth: true,
    });
  },

  forgotPassword(payload: ForgotPasswordRequest): Promise<ApiMessageResponse> {
    return apiRequest<ApiMessageResponse>('/auth/forgot-password', {
      method: 'POST',
      body: payload,
      skipAuth: true,
    });
  },

  resetPassword(payload: ResetPasswordRequest): Promise<ApiMessageResponse> {
    return apiRequest<ApiMessageResponse>('/auth/reset-password', {
      method: 'POST',
      body: payload,
      skipAuth: true,
    });
  },

  changePassword(payload: ChangePasswordRequest): Promise<ApiMessageResponse> {
    return apiRequest<ApiMessageResponse>('/auth/change-password', {
      method: 'POST',
      body: payload,
    });
  },

  getCurrentUser(): Promise<AuthUser> {
    return apiRequest<AuthUser>('/auth/me');
  },

  async logout(): Promise<void> {
    try {
      await apiRequest<void>('/auth/logout', { method: 'POST' });
    } finally {
      clearStoredTokens();
    }
  },
};
