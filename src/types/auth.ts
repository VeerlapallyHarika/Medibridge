export type UserRole = 'PATIENT' | 'DOCTOR' | 'HOSPITAL_ADMIN' | 'PLATFORM_ADMIN';

export type VerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  verificationStatus?: VerificationStatus;
  avatarUrl?: string;
  hospitalId?: string;
  hospitalName?: string;
  emailVerified?: boolean;
  lastLoginAt?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
  rememberMe?: boolean;
}

export interface AuthSessionResponse {
  accessToken: string;
  refreshToken?: string;
  tokenType?: string;
  expiresIn?: number;
  user: AuthUser;
}

export interface PatientRegistrationRequest {
  fullName: string;
  email: string;
  phone: string;
  dateOfBirth: string;
  gender: 'FEMALE' | 'MALE' | 'NON_BINARY' | 'PREFER_NOT_TO_SAY';
  password: string;
  confirmPassword: string;
  acceptTerms: boolean;
  acceptPrivacy: boolean;
}

export interface DoctorRegistrationRequest {
  fullName: string;
  email: string;
  phone: string;
  medicalLicenseNumber: string;
  licensingAuthority: string;
  specialty: string;
  yearsOfExperience: number;
  qualifications: string;
  hospitalName?: string;
  city: string;
  password: string;
  confirmPassword: string;
  acceptTerms: boolean;
  acceptMedicalVerificationConsent: boolean;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
  confirmPassword: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}
