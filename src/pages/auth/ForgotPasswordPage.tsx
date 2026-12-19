import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, CheckCircle2, KeyRound } from 'lucide-react';
import { authService } from '@/services/api/authService';
import {
  forgotPasswordSchema,
  resetPasswordSchema,
  type ForgotPasswordFormValues,
  type ResetPasswordFormValues,
} from '@/schemas/authSchemas';
import { PasswordStrengthHint } from '@/components/common/PasswordStrengthHint';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { ApiError } from '@/types/common';

export function ForgotPasswordPage() {
  const [step, setStep] = useState<'REQUEST' | 'RESET' | 'DONE'>('REQUEST');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const requestForm = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
  });

  const resetForm = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { token: '', newPassword: '', confirmPassword: '' },
  });

  const newPasswordValue = resetForm.watch('newPassword') || '';

  const onRequestSubmit = async (values: ForgotPasswordFormValues) => {
    setErrorMessage(null);
    try {
      const res = await authService.forgotPassword(values);
      setStatusMessage(
        res.message ||
          'If an account matches that email, a password reset token has been sent.',
      );
      setStep('RESET');
    } catch (err) {
      const apiErr = err as ApiError;
      setErrorMessage(apiErr.message || 'Unable to process password reset request.');
    }
  };

  const onResetSubmit = async (values: ResetPasswordFormValues) => {
    setErrorMessage(null);
    try {
      const res = await authService.resetPassword(values);
      setStatusMessage(res.message || 'Your password has been updated successfully.');
      setStep('DONE');
    } catch (err) {
      const apiErr = err as ApiError;
      setErrorMessage(apiErr.message || 'Invalid or expired reset token.');
    }
  };

  return (
    <div className="container flex min-h-[calc(100vh-14rem)] items-center justify-center py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-1.5">
          <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-navy-900 text-white shadow-soft">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-navy-900">Reset Your Password</h1>
          <p className="text-sm text-muted-foreground">
            Recover access to your MediBridge AI portal securely.
          </p>
        </div>

        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-lg">
              {step === 'REQUEST'
                ? 'Request Reset Code'
                : step === 'RESET'
                  ? 'Enter Reset Token & New Password'
                  : 'Password Updated'}
            </CardTitle>
            <CardDescription>
              {step === 'REQUEST'
                ? 'Enter the email address associated with your account.'
                : step === 'RESET'
                  ? 'Paste the verification token sent to your email and set a strong password.'
                  : 'You can now sign in with your new credentials.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {errorMessage && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                <AlertTitle>Error</AlertTitle>
                <AlertDescription>{errorMessage}</AlertDescription>
              </Alert>
            )}

            {statusMessage && step !== 'REQUEST' && (
              <Alert variant="success">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <AlertTitle>{step === 'DONE' ? 'Success' : 'Email Sent'}</AlertTitle>
                <AlertDescription>{statusMessage}</AlertDescription>
              </Alert>
            )}

            {step === 'REQUEST' && (
              <form
                onSubmit={requestForm.handleSubmit(onRequestSubmit)}
                className="space-y-4"
                noValidate
              >
                <div className="space-y-1.5">
                  <Label htmlFor="fp-email">Email Address</Label>
                  <Input
                    id="fp-email"
                    type="email"
                    placeholder="you@example.com"
                    {...requestForm.register('email')}
                  />
                  {requestForm.formState.errors.email && (
                    <p className="text-xs text-red-600">
                      {requestForm.formState.errors.email.message}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  variant="secondary"
                  className="w-full"
                  isLoading={requestForm.formState.isSubmitting}
                >
                  Send Reset Instructions
                </Button>

                <div className="flex items-center justify-between pt-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setStep('RESET')}
                    className="font-medium text-teal-700 hover:underline"
                  >
                    Already have a reset token?
                  </button>
                  <Link to="/login" className="text-muted-foreground hover:text-navy-900">
                    Back to Sign In
                  </Link>
                </div>
              </form>
            )}

            {step === 'RESET' && (
              <form
                onSubmit={resetForm.handleSubmit(onResetSubmit)}
                className="space-y-4"
                noValidate
              >
                <div className="space-y-1.5">
                  <Label htmlFor="rp-token">Reset Token</Label>
                  <Input
                    id="rp-token"
                    placeholder="Paste verification token"
                    {...resetForm.register('token')}
                  />
                  {resetForm.formState.errors.token && (
                    <p className="text-xs text-red-600">
                      {resetForm.formState.errors.token.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="rp-password">New Password</Label>
                  <Input id="rp-password" type="password" {...resetForm.register('newPassword')} />
                  {resetForm.formState.errors.newPassword && (
                    <p className="text-xs text-red-600">
                      {resetForm.formState.errors.newPassword.message}
                    </p>
                  )}
                  <PasswordStrengthHint password={newPasswordValue} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="rp-confirm">Confirm New Password</Label>
                  <Input
                    id="rp-confirm"
                    type="password"
                    {...resetForm.register('confirmPassword')}
                  />
                  {resetForm.formState.errors.confirmPassword && (
                    <p className="text-xs text-red-600">
                      {resetForm.formState.errors.confirmPassword.message}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  variant="secondary"
                  className="w-full"
                  isLoading={resetForm.formState.isSubmitting}
                >
                  Update Password
                </Button>
              </form>
            )}

            {step === 'DONE' && (
              <Button variant="secondary" className="w-full" asChild>
                <Link to="/login">Return to Sign In</Link>
              </Button>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
