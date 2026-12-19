import type { VerificationStatus } from './auth';

export type ConsultationMode = 'IN_PERSON' | 'TELEHEALTH';

export type AppointmentStatus =
  | 'REQUESTED'
  | 'PENDING_HOSPITAL_CONFIRMATION'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'DECLINED'
  | 'REJECTED'
  | 'RESCHEDULED'
  | 'NO_SHOW';

export interface HospitalDepartment {
  id: string;
  hospitalId: string;
  name: string;
  description?: string;
  headDoctorName?: string;
  doctorCount?: number;
  active: boolean;
}

export interface Hospital {
  id: string;
  name: string;
  type: 'GENERAL' | 'SPECIALTY' | 'TEACHING' | 'CLINIC' | 'DIAGNOSTIC_CENTER';
  addressLine: string;
  city: string;
  state: string;
  postalCode?: string;
  country?: string;
  phone: string;
  email?: string;
  website?: string;
  emergencyAvailable: boolean;
  telehealthSupported?: boolean;
  verificationStatus: VerificationStatus;
  accreditationNumber?: string;
  description?: string;
  specialties: string[];
  departments?: HospitalDepartment[];
  bedCapacity?: number;
  operatingHours?: string;
  sourceName?: string | null;
  sourceUrl?: string | null;
  lastVerifiedAt?: string | null;
  externalId?: string | null;
  branchName?: string | null;
  directorySourceUrls?: string[];
  listingStatus?: string | null;
  medibridgeVerified?: boolean;
  createdAt?: string;
}

export interface Doctor {
  id: string;
  userId?: string | null;
  fullName?: string | null;
  specialty: string;
  subSpecialties?: string[];
  qualifications?: string | null;
  medicalLicenseNumber?: string | null;
  licensingAuthority?: string | null;
  yearsOfExperience: number;
  hospitalId?: string | null;
  hospitalName?: string | null;
  departmentId?: string;
  departmentName?: string;
  city?: string | null;
  bio?: string | null;
  languages?: string[];
  consultationModes: ConsultationMode[];
  consultationFee?: number | null;
  currency?: string | null;
  acceptingNewPatients: boolean;
  verificationStatus: VerificationStatus;
  nextAvailableSlot?: string | null;
  listingType?: 'REGISTERED' | 'DIRECTORY' | string;
  claimStatus?: 'CLAIMED' | 'UNCLAIMED' | 'PENDING_VERIFICATION' | string;
  registeredOnMediBridge?: boolean;
  bookableOnMediBridge?: boolean;
  sourceName?: string | null;
  sourceUrl?: string | null;
  lastVerifiedAt?: string | null;
  publicContactPhone?: string | null;
  publicContactEmail?: string | null;
  publicContactWebsite?: string | null;
  externalId?: string | null;
  designation?: string | null;
  experienceText?: string | null;
  publishedConsultationWindow?: string | null;
  directoryStatus?: string | null;
  bookingMode?: string | null;
  medibridgeCredentialVerified?: boolean;
  liveMediBridgeAvailability?: boolean;
  bookingEnabled?: boolean;
}

export interface DoctorAvailabilityRule {
  id: string;
  doctorId: string;
  dayOfWeek: 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY';
  startTime: string;
  endTime: string;
  slotDurationMinutes: number;
  consultationMode: ConsultationMode | 'BOTH';
  hospitalId?: string;
  active: boolean;
}

export interface AvailabilityException {
  id: string;
  doctorId: string;
  date: string;
  available: boolean;
  reason?: string;
  customStartTime?: string;
  customEndTime?: string;
}

export interface TimeSlotOption {
  slotId: string;
  date: string;
  startTime: string;
  endTime: string;
  mode: ConsultationMode;
  available: boolean;
}

export interface Appointment {
  id: string;
  referenceCode?: string;
  patientId: string;
  patientName: string;
  patientContactNumber?: string | null;
  doctorId: string;
  doctorName: string;
  doctorSpecialty?: string;
  hospitalId?: string;
  hospitalName?: string;
  departmentName?: string;
  scheduledAt: string;
  preferredTimeNote?: string | null;
  requestType?: string | null;
  durationMinutes?: number;
  mode: ConsultationMode;
  status: AppointmentStatus;
  reasonForVisit: string;
  symptomsSummary?: string;
  attachedReportIds?: string[];
  notesForDoctor?: string;
  cancellationReason?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CreateAppointmentRequest {
  doctorId: string;
  hospitalId?: string;
  scheduledAt?: string;
  preferredDate?: string;
  preferredTime?: string;
  preferredTimeNote?: string;
  mode: ConsultationMode;
  reasonForVisit: string;
  patientContactNumber?: string;
  symptomsSummary?: string;
  attachedReportIds?: string[];
  notesForDoctor?: string;
}

export interface ConsultationNote {
  id: string;
  appointmentId: string;
  patientId: string;
  patientName?: string;
  doctorId: string;
  doctorName?: string;
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
  followUpRecommended: boolean;
  followUpDate?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface PatientHealthProfile {
  patientId: string;
  fullName?: string;
  dateOfBirth?: string;
  gender?: string;
  bloodGroup?: string;
  heightCm?: number | null;
  weightKg?: number | null;
  allergies: string[];
  chronicConditions: string[];
  currentMedications: string[];
  surgicalHistory?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelation?: string;
  completionPercentage?: number;
  updatedAt?: string;
}

export interface AuthorizedPatientSummary {
  patientId: string;
  fullName: string;
  age?: number;
  gender?: string;
  bloodGroup?: string;
  lastAppointmentAt?: string;
  consentGrantedAt?: string;
  consentScope: string[];
}
