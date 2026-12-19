import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Eye, EyeOff, Lock } from 'lucide-react';
import { getDashboardPathForRole, useAuth } from '@/contexts/AuthContext';
import { loginSchema, type LoginFormValues } from '@/schemas/authSchemas';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { ApiError } from '@/types/common';

export function LoginPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
      rememberMe: false,
    },
  });

  const rememberMe = Boolean(watch('rememberMe'));

  const onSubmit = async (values: LoginFormValues) => {
    setAuthError(null);
    try {
      const user = await login(values);
      const state = location.state as { from?: { pathname?: string } } | null;
      const searchParams = new URLSearchParams(location.search);
      const redirectParam = searchParams.get('redirect');
      const targetPath =
        redirectParam || state?.from?.pathname || getDashboardPathForRole(user.role);
      navigate(targetPath, { replace: true });
    } catch (err) {
      const apiErr = err as ApiError;
      setAuthError(apiErr.message || 'Invalid credentials or authentication service unavailable.');
    }
  };

  return (
    <div className="container flex min-h-[calc(100vh-14rem)] items-center justify-center py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-1.5">
          <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-navy-900 text-white shadow-soft">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-navy-900">Sign in to MediBridge AI</h1>
          <p className="text-sm text-muted-foreground">
            Access your Patient, Doctor, Hospital Admin, or Platform Admin portal.
          </p>
        </div>

        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-lg">Account Authentication</CardTitle>
            <CardDescription>Enter your registered email and password.</CardDescription>
          </CardHeader>
          <CardContent>
            {authError && (
              <Alert variant="destructive" className="mb-5">
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                <AlertTitle>Sign-in failed</AlertTitle>
                <AlertDescription>{authError}</AlertDescription>
              </Alert>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="login-email">Email Address</Label>
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  {...register('email')}
                />
                {errors.email && <p className="text-xs text-red-600">{errors.email.message}</p>}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="login-password">Password</Label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-medium text-teal-700 hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <Input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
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
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-sm text-navy-700">
                <Checkbox
                  checked={rememberMe}
                  onCheckedChange={(checked) => setValue('rememberMe', Boolean(checked))}
                />
                <span>Keep me signed in on this device</span>
              </label>

              <Button type="submit" variant="secondary" className="w-full" isLoading={isSubmitting}>
                Sign In
              </Button>
            </form>

            <div className="mt-6 border-t border-border pt-4 text-center text-xs text-muted-foreground space-y-2">
              <p>New to MediBridge AI?</p>
              <div className="flex flex-wrap justify-center gap-3 font-medium">
                <Link to="/register/patient" className="text-teal-700 hover:underline">
                  Create Patient Account
                </Link>
                <span>&middot;</span>
                <Link to="/register/doctor" className="text-navy-800 hover:underline">
                  Register as Clinician
                </Link>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
