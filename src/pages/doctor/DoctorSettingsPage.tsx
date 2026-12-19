import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { KeyRound, Save } from 'lucide-react';
import { authService } from '@/services/api/authService';
import { doctorService, type DoctorSettings } from '@/services/api/doctorService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { changePasswordSchema, type ChangePasswordFormValues } from '@/schemas/authSchemas';
import type { ApiError } from '@/types/common';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { PasswordStrengthHint } from '@/components/common/PasswordStrengthHint';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/toast';

export function DoctorSettingsPage() {
  const { toast } = useToast();
  const [settings, setSettings] = useState<DoctorSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const { data, isLoading, error, refetch } = useApiQuery(() => doctorService.getSettings(), []);

  useEffect(() => {
    if (data) setSettings(data);
  }, [data]);

  const passwordForm = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const newPassword = passwordForm.watch('newPassword') || '';

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      await doctorService.updateSettings(settings);
      toast({ variant: 'success', title: 'Clinician settings saved' });
    } catch {
      toast({ variant: 'error', title: 'Unable to save settings' });
    } finally {
      setSaving(false);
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
      setPasswordError(apiErr.message || 'Unable to change password.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clinician Settings"
        description="Configure appointment notifications, default slot length, and account security."
      />

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={!settings}
        emptyTitle="Settings unavailable"
        emptyDescription="Clinician settings could not be loaded."
        onRetry={() => void refetch()}
      >
        {settings && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Scheduling &amp; Alert Preferences</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveSettings} className="space-y-4">
                {[
                  {
                    key: 'emailNotifications' as const,
                    label: 'Email Notifications',
                    desc: 'Receive email summaries for schedule activity.',
                  },
                  {
                    key: 'newRequestAlerts' as const,
                    label: 'New Appointment Request Alerts',
                    desc: 'Notify immediately when a patient requests a visit.',
                  },
                  {
                    key: 'cancellationAlerts' as const,
                    label: 'Cancellation Alerts',
                    desc: 'Notify when a patient cancels or reschedules an appointment.',
                  },
                  {
                    key: 'autoAcceptReturningPatients' as const,
                    label: 'Auto-Confirm Returning Patients',
                    desc: 'Automatically confirm bookings from previously consulted patients.',
                  },
                ].map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-4 rounded-lg border border-border p-3.5"
                  >
                    <div>
                      <p className="text-sm font-medium text-navy-900">{item.label}</p>
                      <p className="text-xs text-muted-foreground">{item.desc}</p>
                    </div>
                    <Switch
                      checked={settings[item.key]}
                      onCheckedChange={(c) => setSettings({ ...settings, [item.key]: c })}
                    />
                  </div>
                ))}

                <div className="max-w-xs space-y-1.5 pt-2">
                  <Label>Default Appointment Duration</Label>
                  <Select
                    value={String(settings.defaultAppointmentDurationMinutes)}
                    onValueChange={(v) =>
                      setSettings({
                        ...settings,
                        defaultAppointmentDurationMinutes: Number(v),
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="15">15 minutes</SelectItem>
                      <SelectItem value="20">20 minutes</SelectItem>
                      <SelectItem value="30">30 minutes</SelectItem>
                      <SelectItem value="45">45 minutes</SelectItem>
                      <SelectItem value="60">60 minutes</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <Button type="submit" variant="secondary" isLoading={saving}>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  Save Preferences
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </ServiceState>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Change Password</CardTitle>
          <CardDescription>Protect your clinical workspace credentials.</CardDescription>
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
              <Label htmlFor="doc-cp-current">Current Password</Label>
              <Input
                id="doc-cp-current"
                type="password"
                {...passwordForm.register('currentPassword')}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="doc-cp-new">New Password</Label>
              <Input id="doc-cp-new" type="password" {...passwordForm.register('newPassword')} />
              <PasswordStrengthHint password={newPassword} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="doc-cp-confirm">Confirm New Password</Label>
              <Input
                id="doc-cp-confirm"
                type="password"
                {...passwordForm.register('confirmPassword')}
              />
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
    </div>
  );
}
