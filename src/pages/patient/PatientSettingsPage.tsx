import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Bell, KeyRound, LogOut, RotateCcw, Save, Shield, User } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { authService } from '@/services/api/authService';
import { patientService, type PatientAccountSettings } from '@/services/api/patientService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { changePasswordSchema, type ChangePasswordFormValues } from '@/schemas/authSchemas';
import type { ApiError } from '@/types/common';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { PasswordStrengthHint } from '@/components/common/PasswordStrengthHint';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/toast';

export function PatientSettingsPage() {
  const { toast } = useToast();
  const { logout } = useAuth();
  const navigate = useNavigate();

  const [settingsState, setSettingsState] = useState<PatientAccountSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const { data, isLoading, error, refetch } = useApiQuery(() => patientService.getSettings(), []);

  useEffect(() => {
    if (data) setSettingsState(data);
  }, [data]);

  const hasUnsavedSettings =
    Boolean(data && settingsState) && JSON.stringify(data) !== JSON.stringify(settingsState);

  const passwordForm = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const newPassword = passwordForm.watch('newPassword') || '';

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsState) return;
    setSavingSettings(true);
    try {
      const updated = await patientService.updateSettings(settingsState);
      setSettingsState(updated);
      toast({ variant: 'success', title: 'Account settings updated' });
      await refetch();
    } catch (err) {
      const apiErr = err as ApiError;
      toast({
        variant: 'error',
        title: 'Save failed',
        description: apiErr.message || 'Unable to update settings.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleChangePassword = async (values: ChangePasswordFormValues) => {
    setPasswordError(null);
    try {
      await authService.changePassword(values);
      toast({ variant: 'success', title: 'Password updated successfully' });
      passwordForm.reset();
    } catch (err) {
      const apiErr = err as ApiError;
      setPasswordError(apiErr.message || 'Could not update password.');
    }
  };

  const handleConfirmLogout = async () => {
    setLogoutConfirmOpen(false);
    await logout();
    navigate('/login');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', href: '/patient/dashboard' },
          { label: 'Settings' },
        ]}
        title="Account Settings"
        description="Manage contact details, notification preferences, report sharing defaults, and account security."
      />

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={!settingsState}
        emptyTitle="Settings unavailable"
        emptyDescription="Your account preferences could not be loaded."
        onRetry={() => void refetch()}
      >
        {settingsState && (
          <form onSubmit={handleSaveSettings} className="space-y-6">
            <Card className="rounded-2xl border-border/80">
              <CardHeader className="pb-4">
                <CardTitle className="flex items-center gap-2 text-base">
                  <User className="h-4 w-4 text-teal-600" aria-hidden="true" />
                  Account &amp; Contact Information
                </CardTitle>
                <CardDescription>
                  Update your display name and phone number. Your login email is read-only.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="set-name">Full Name</Label>
                  <Input
                    id="set-name"
                    value={settingsState.fullName}
                    onChange={(e) =>
                      setSettingsState({ ...settingsState, fullName: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-email">Email</Label>
                  <Input id="set-email" value={settingsState.email} disabled className="bg-slate-50" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-phone">Phone</Label>
                  <Input
                    id="set-phone"
                    value={settingsState.phone}
                    onChange={(e) =>
                      setSettingsState({ ...settingsState, phone: e.target.value })
                    }
                  />
                </div>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border-border/80">
              <CardHeader className="pb-4">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Bell className="h-4 w-4 text-teal-600" aria-hidden="true" />
                  Notifications &amp; Privacy Sharing
                </CardTitle>
                <CardDescription>
                  Control how MediBridge contacts you and shares uploaded reports with confirmed doctors.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {[
                  {
                    key: 'emailNotifications' as const,
                    label: 'Email Notifications',
                    desc: 'Receive updates for account activity and appointment changes.',
                  },
                  {
                    key: 'appointmentReminders' as const,
                    label: 'Appointment Reminders',
                    desc: 'Receive timely reminders before scheduled consultations.',
                  },
                  {
                    key: 'aiReportAlerts' as const,
                    label: 'Report Processing Alerts',
                    desc: 'Notify when uploaded PDF medical reports finish extraction.',
                  },
                  {
                    key: 'shareReportsWithBookedDoctors' as const,
                    label: 'Default Report Sharing with Booked Doctors',
                    desc: 'Allow doctors on active confirmed bookings to view attached reports.',
                  },
                ].map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-4 rounded-xl border border-border/80 bg-slate-50/40 p-3.5 transition-colors hover:bg-slate-50"
                  >
                    <div>
                      <p className="text-sm font-medium text-navy-900">{item.label}</p>
                      <p className="text-xs text-muted-foreground">{item.desc}</p>
                    </div>
                    <Switch
                      checked={settingsState[item.key]}
                      onCheckedChange={(checked) =>
                        setSettingsState({ ...settingsState, [item.key]: checked })
                      }
                      aria-label={item.label}
                    />
                  </div>
                ))}

                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                  <Button type="submit" variant="secondary" isLoading={savingSettings}>
                    <Save className="h-4 w-4" aria-hidden="true" />
                    Save Preferences
                  </Button>
                  {hasUnsavedSettings && data && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={savingSettings}
                      onClick={() => setSettingsState(data)}
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      Cancel Changes
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          </form>
        )}
      </ServiceState>

      <Card className="rounded-2xl border-border/80">
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-2 text-base">
            <Shield className="h-4 w-4 text-teal-600" aria-hidden="true" />
            Security &amp; Password
          </CardTitle>
          <CardDescription>Keep your MediBridge AI account protected with a strong password.</CardDescription>
        </CardHeader>
        <CardContent>
          {passwordError && (
            <Alert variant="destructive" className="mb-4">
              <AlertDescription>{passwordError}</AlertDescription>
            </Alert>
          )}
          <form
            onSubmit={passwordForm.handleSubmit(handleChangePassword)}
            className="max-w-md space-y-4"
            noValidate
          >
            <div className="space-y-1.5">
              <Label htmlFor="cp-current">Current Password</Label>
              <Input
                id="cp-current"
                type="password"
                {...passwordForm.register('currentPassword')}
              />
              {passwordForm.formState.errors.currentPassword && (
                <p className="text-xs text-red-600">
                  {passwordForm.formState.errors.currentPassword.message}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cp-new">New Password</Label>
              <Input id="cp-new" type="password" {...passwordForm.register('newPassword')} />
              {passwordForm.formState.errors.newPassword && (
                <p className="text-xs text-red-600">
                  {passwordForm.formState.errors.newPassword.message}
                </p>
              )}
              <PasswordStrengthHint password={newPassword} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cp-confirm">Confirm New Password</Label>
              <Input
                id="cp-confirm"
                type="password"
                {...passwordForm.register('confirmPassword')}
              />
              {passwordForm.formState.errors.confirmPassword && (
                <p className="text-xs text-red-600">
                  {passwordForm.formState.errors.confirmPassword.message}
                </p>
              )}
            </div>
            <Button
              type="submit"
              variant="outline"
              isLoading={passwordForm.formState.isSubmitting}
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              Update Password
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="rounded-2xl border-red-200/70 bg-red-50/20">
        <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-navy-900">Sign out of MediBridge</h2>
            <p className="text-xs text-muted-foreground">
              End your active session on this browser. You can sign back in at any time.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
            onClick={() => setLogoutConfirmOpen(true)}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign Out
          </Button>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={logoutConfirmOpen}
        onOpenChange={setLogoutConfirmOpen}
        title="Sign out of MediBridge?"
        description="Your current session will end and you will be redirected to the sign-in screen."
        confirmLabel="Sign Out"
        variant="destructive"
        onConfirm={() => void handleConfirmLogout()}
      />
    </div>
  );
}
