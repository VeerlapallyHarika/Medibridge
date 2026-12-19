import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, CheckCircle2, Eye, EyeOff, UserPlus } from 'lucide-react';
import { authService } from '@/services/api/authService';
import {
  patientRegistrationSchema,
  type PatientRegistrationFormValues,
} from '@/schemas/authSchemas';
import { PasswordStrengthHint } from '@/components/common/PasswordStrengthHint';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { ApiError } from '@/types/common';

export function PatientRegisterPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [registeredMessage, setRegisteredMessage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<PatientRegistrationFormValues>({
    resolver: zodResolver(patientRegistrationSchema),
    defaultValues: {
      gender: 'PREFER_NOT_TO_SAY',
      password: '',
      confirmPassword: '',
      acceptTerms: false,
      acceptPrivacy: false,
    },
  });

  const password = watch('password') || '';
  const gender = watch('gender');
  const acceptTerms = Boolean(watch('acceptTerms'));
  const acceptPrivacy = Boolean(watch('acceptPrivacy'));

  const onSubmit = async (values: PatientRegistrationFormValues) => {
    setSubmitError(null);
    try {
      const res = await authService.registerPatient(values);
      setRegisteredMessage(
        res.message || 'Your patient account has been created. You may now sign in.',
      );
    } catch (err) {
      const apiErr = err as ApiError;
      setSubmitError(apiErr.message || 'Registration failed. Please verify your details.');
    }
  };

  return (
    <div className="container py-12">
      <div className="mx-auto max-w-xl space-y-6">
        <div className="text-center space-y-1.5">
          <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-teal-600 text-white shadow-soft">
            <UserPlus className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-navy-900">Patient Registration</h1>
          <p className="text-sm text-muted-foreground">
            Create your secure MediBridge AI account to access symptom guidance, report analysis,
            and verified appointments.
          </p>
        </div>

        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-lg">Patient Account Details</CardTitle>
            <CardDescription>
              Clinician?{' '}
              <Link to="/register/doctor" className="font-medium text-teal-700 hover:underline">
                Register as a Doctor instead
              </Link>
              .
            </CardDescription>
          </CardHeader>
          <CardContent>
            {registeredMessage ? (
              <div className="space-y-4">
                <Alert variant="success">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <AlertTitle>Account Created</AlertTitle>
                  <AlertDescription>{registeredMessage}</AlertDescription>
                </Alert>
                <Button variant="secondary" className="w-full" asChild>
                  <Link to="/login">Proceed to Sign In</Link>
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

                <div className="space-y-1.5">
                  <Label htmlFor="pat-fullName">Full Legal Name</Label>
                  <Input id="pat-fullName" {...register('fullName')} placeholder="Jordan Alvarez" />
                  {errors.fullName && (
                    <p className="text-xs text-red-600">{errors.fullName.message}</p>
                  )}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="pat-email">Email Address</Label>
                    <Input
                      id="pat-email"
                      type="email"
                      {...register('email')}
                      placeholder="jordan@example.com"
                    />
                    {errors.email && (
                      <p className="text-xs text-red-600">{errors.email.message}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pat-phone">Phone Number</Label>
                    <Input
                      id="pat-phone"
                      type="tel"
                      {...register('phone')}
                      placeholder="+1 (555) 234-5678"
                    />
                    {errors.phone && (
                      <p className="text-xs text-red-600">{errors.phone.message}</p>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="pat-dob">Date of Birth</Label>
                    <Input id="pat-dob" type="date" {...register('dateOfBirth')} />
                    {errors.dateOfBirth && (
                      <p className="text-xs text-red-600">{errors.dateOfBirth.message}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pat-gender">Gender</Label>
                    <Select
                      value={gender}
                      onValueChange={(val) =>
                        setValue('gender', val as PatientRegistrationFormValues['gender'], {
                          shouldValidate: true,
                        })
                      }
                    >
                      <SelectTrigger id="pat-gender">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="FEMALE">Female</SelectItem>
                        <SelectItem value="MALE">Male</SelectItem>
                        <SelectItem value="NON_BINARY">Non-binary</SelectItem>
                        <SelectItem value="PREFER_NOT_TO_SAY">Prefer not to say</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="pat-password">Password</Label>
                  <div className="relative">
                    <Input
                      id="pat-password"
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
                  <Label htmlFor="pat-confirm">Confirm Password</Label>
                  <Input
                    id="pat-confirm"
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
                      and acknowledge MediBridge AI does not provide medical diagnoses.
                    </span>
                  </label>
                  {errors.acceptTerms && (
                    <p className="text-xs text-red-600">{errors.acceptTerms.message}</p>
                  )}

                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-navy-800">
                    <Checkbox
                      checked={acceptPrivacy}
                      onCheckedChange={(c) =>
                        setValue('acceptPrivacy', Boolean(c), { shouldValidate: true })
                      }
                    />
                    <span>
                      I have read and accept the{' '}
                      <Link
                        to="/privacy-policy"
                        className="font-medium text-teal-700 hover:underline"
                      >
                        Privacy Policy
                      </Link>
                      .
                    </span>
                  </label>
                  {errors.acceptPrivacy && (
                    <p className="text-xs text-red-600">{errors.acceptPrivacy.message}</p>
                  )}
                </div>

                <Button type="submit" variant="secondary" className="w-full" isLoading={isSubmitting}>
                  Create Patient Account
                </Button>

                <p className="text-center text-xs text-muted-foreground">
                  Already have an account?{' '}
                  <Link to="/login" className="font-medium text-teal-700 hover:underline">
                    Sign In
                  </Link>
                </p>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
