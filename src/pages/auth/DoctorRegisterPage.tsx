import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Stethoscope } from 'lucide-react';
import { authService } from '@/services/api/authService';
import {
  doctorRegistrationSchema,
  type DoctorRegistrationFormValues,
} from '@/schemas/authSchemas';
import { PasswordStrengthHint } from '@/components/common/PasswordStrengthHint';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { ApiError } from '@/types/common';

export function DoctorRegisterPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [registeredMessage, setRegisteredMessage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<DoctorRegistrationFormValues>({
    resolver: zodResolver(doctorRegistrationSchema),
    defaultValues: {
      yearsOfExperience: 0,
      password: '',
      confirmPassword: '',
      acceptTerms: false,
      acceptMedicalVerificationConsent: false,
    },
  });

  const password = watch('password') || '';
  const acceptTerms = Boolean(watch('acceptTerms'));
  const acceptVerification = Boolean(watch('acceptMedicalVerificationConsent'));

  const onSubmit = async (values: DoctorRegistrationFormValues) => {
    setSubmitError(null);
    try {
      const res = await authService.registerDoctor(values);
      setRegisteredMessage(
        res.message ||
          'Your clinician registration has been submitted for credential verification. You will be notified once reviewed.',
      );
    } catch (err) {
      const apiErr = err as ApiError;
      setSubmitError(apiErr.message || 'Unable to submit doctor registration.');
    }
  };

  return (
    <div className="container py-12">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="text-center space-y-1.5">
          <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-navy-900 text-white shadow-soft">
            <Stethoscope className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-navy-900">Clinician &amp; Doctor Registration</h1>
          <p className="text-sm text-muted-foreground">
            Submit your medical credentials to join verified care networks on MediBridge AI.
          </p>
        </div>

        <Alert variant="info">
          <AlertTitle>Credential Verification Workflow</AlertTitle>
          <AlertDescription>
            All doctor accounts undergo license verification by Platform Administrators before
            appearing in patient discovery or accepting appointments.
          </AlertDescription>
        </Alert>

        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-lg">Clinician Profile &amp; Licensing</CardTitle>
            <CardDescription>
              Looking for patient care?{' '}
              <Link to="/register/patient" className="font-medium text-teal-700 hover:underline">
                Register as a Patient
              </Link>
              .
            </CardDescription>
          </CardHeader>
          <CardContent>
            {registeredMessage ? (
              <div className="space-y-4">
                <Alert variant="success">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <AlertTitle>Application Submitted</AlertTitle>
                  <AlertDescription>{registeredMessage}</AlertDescription>
                </Alert>
                <Button variant="default" className="w-full" asChild>
                  <Link to="/login">Return to Sign In</Link>
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
                {submitError && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" aria-hidden="true" />
                    <AlertTitle>Registration Error</AlertTitle>
                    <AlertDescription>{submitError}</AlertDescription>
                  </Alert>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="doc-fullName">Full Name (with title)</Label>
                    <Input id="doc-fullName" {...register('fullName')} placeholder="Dr. Elena Brooks" />
                    {errors.fullName && (
                      <p className="text-xs text-red-600">{errors.fullName.message}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="doc-email">Professional Email</Label>
                    <Input
                      id="doc-email"
                      type="email"
                      {...register('email')}
                      placeholder="elena.brooks@hospital.org"
                    />
                    {errors.email && (
                      <p className="text-xs text-red-600">{errors.email.message}</p>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="doc-phone">Contact Phone</Label>
                    <Input id="doc-phone" type="tel" {...register('phone')} placeholder="+1 (555) 987-6543" />
                    {errors.phone && (
                      <p className="text-xs text-red-600">{errors.phone.message}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="doc-city">Practice City</Label>
                    <Input id="doc-city" {...register('city')} placeholder="Seattle" />
                    {errors.city && <p className="text-xs text-red-600">{errors.city.message}</p>}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="doc-license">Medical License Number</Label>
                    <Input
                      id="doc-license"
                      {...register('medicalLicenseNumber')}
                      placeholder="MD-849201"
                    />
                    {errors.medicalLicenseNumber && (
                      <p className="text-xs text-red-600">{errors.medicalLicenseNumber.message}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="doc-authority">Licensing Authority / Board</Label>
                    <Input
                      id="doc-authority"
                      {...register('licensingAuthority')}
                      placeholder="State Medical Board"
                    />
                    {errors.licensingAuthority && (
                      <p className="text-xs text-red-600">{errors.licensingAuthority.message}</p>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="doc-specialty">Primary Specialty</Label>
                    <Input id="doc-specialty" {...register('specialty')} placeholder="Cardiology" />
                    {errors.specialty && (
                      <p className="text-xs text-red-600">{errors.specialty.message}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="doc-qualifications">Qualifications</Label>
                    <Input
                      id="doc-qualifications"
                      {...register('qualifications')}
                      placeholder="MD, FACC"
                    />
                    {errors.qualifications && (
                      <p className="text-xs text-red-600">{errors.qualifications.message}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="doc-exp">Years of Experience</Label>
                    <Input
                      id="doc-exp"
                      type="number"
                      min={0}
                      max={70}
                      {...register('yearsOfExperience')}
                    />
                    {errors.yearsOfExperience && (
                      <p className="text-xs text-red-600">{errors.yearsOfExperience.message}</p>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="doc-hospital">Primary Hospital Affiliation (Optional)</Label>
                  <Input
                    id="doc-hospital"
                    {...register('hospitalName')}
                    placeholder="Independent practice or hospital name"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="doc-password">Password</Label>
                  <div className="relative">
                    <Input
                      id="doc-password"
                      type={showPassword ? 'text' : 'password'}
                      className="pr-10"
                      {...register('password')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-2.5 rounded p-1 text-muted-foreground hover:text-navy-900"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {errors.password && (
                    <p className="text-xs text-red-600">{errors.password.message}</p>
                  )}
                  <PasswordStrengthHint password={password} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="doc-confirm">Confirm Password</Label>
                  <Input
                    id="doc-confirm"
                    type={showPassword ? 'text' : 'password'}
                    {...register('confirmPassword')}
                  />
                  {errors.confirmPassword && (
                    <p className="text-xs text-red-600">{errors.confirmPassword.message}</p>
                  )}
                </div>

                <div className="space-y-2.5 pt-1">
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-navy-800">
                    <Checkbox
                      checked={acceptTerms}
                      onCheckedChange={(c) =>
                        setValue('acceptTerms', Boolean(c), { shouldValidate: true })
                      }
                    />
                    <span>
                      I agree to the{' '}
                      <Link to="/terms" className="font-medium text-teal-700 hover:underline">
                        Terms of Service
                      </Link>{' '}
                      and{' '}
                      <Link
                        to="/privacy-policy"
                        className="font-medium text-teal-700 hover:underline"
                      >
                        Privacy Policy
                      </Link>
                      .
                    </span>
                  </label>
                  {errors.acceptTerms && (
                    <p className="text-xs text-red-600">{errors.acceptTerms.message}</p>
                  )}

                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-navy-800">
                    <Checkbox
                      checked={acceptVerification}
                      onCheckedChange={(c) =>
                        setValue('acceptMedicalVerificationConsent', Boolean(c), {
                          shouldValidate: true,
                        })
                      }
                    />
                    <span>
                      I certify my medical license information is accurate and authorize MediBridge
                      AI compliance administrators to verify my credentials.
                    </span>
                  </label>
                  {errors.acceptMedicalVerificationConsent && (
                    <p className="text-xs text-red-600">
                      {errors.acceptMedicalVerificationConsent.message}
                    </p>
                  )}
                </div>

                <Button type="submit" className="w-full" isLoading={isSubmitting}>
                  Submit Clinician Application
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
