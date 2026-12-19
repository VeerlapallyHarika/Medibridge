import { z } from 'zod';

export const passwordPolicySchema = z
  .string()
  .min(10, 'Password must be at least 10 characters long')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number')
  .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character');

export const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean().optional(),
});

export type LoginFormValues = z.infer<typeof loginSchema>;

export const patientRegistrationSchema = z
  .object({
    fullName: z.string().min(2, 'Full name is required'),
    email: z.string().email('Enter a valid email address'),
    phone: z.string().min(7, 'Enter a valid phone number'),
    dateOfBirth: z.string().min(1, 'Date of birth is required'),
    gender: z.enum(['FEMALE', 'MALE', 'NON_BINARY', 'PREFER_NOT_TO_SAY']),
    password: passwordPolicySchema,
    confirmPassword: z.string().min(1, 'Please confirm your password'),
    acceptTerms: z.boolean().refine((val) => val, {
      message: 'You must accept the Terms of Service',
    }),
    acceptPrivacy: z.boolean().refine((val) => val, {
      message: 'You must acknowledge the Privacy Policy',
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export type PatientRegistrationFormValues = z.infer<typeof patientRegistrationSchema>;

export const doctorRegistrationSchema = z
  .object({
    fullName: z.string().min(2, 'Full name is required'),
    email: z.string().email('Enter a valid professional email address'),
    phone: z.string().min(7, 'Enter a valid phone number'),
    medicalLicenseNumber: z.string().min(4, 'Medical license number is required'),
    licensingAuthority: z.string().min(2, 'Licensing authority / medical board is required'),
    specialty: z.string().min(2, 'Primary medical specialty is required'),
    yearsOfExperience: z.coerce
      .number()
      .min(0, 'Years of experience cannot be negative')
      .max(70, 'Enter a valid number of years'),
    qualifications: z.string().min(2, 'Qualifications (e.g., MD, MBBS, DO) are required'),
    hospitalName: z.string().optional(),
    city: z.string().min(2, 'City is required'),
    password: passwordPolicySchema,
    confirmPassword: z.string().min(1, 'Please confirm your password'),
    acceptTerms: z.boolean().refine((val) => val, {
      message: 'You must accept the Terms of Service',
    }),
    acceptMedicalVerificationConsent: z.boolean().refine((val) => val, {
      message: 'You must consent to credential verification before clinical listing',
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export type DoctorRegistrationFormValues = z.infer<typeof doctorRegistrationSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().email('Enter the email address associated with your account'),
});

export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    token: z.string().min(6, 'Enter the verification token sent to your email'),
    newPassword: passwordPolicySchema,
    confirmPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: passwordPolicySchema,
    confirmPassword: z.string().min(1, 'Confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export type ChangePasswordFormValues = z.infer<typeof changePasswordSchema>;
