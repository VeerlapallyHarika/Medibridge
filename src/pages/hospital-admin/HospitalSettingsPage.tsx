import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { hospitalAdminService } from '@/services/api/hospitalAdminService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { HospitalSettings } from '@/types/admin';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/toast';

export function HospitalSettingsPage() {
  const { toast } = useToast();
  const [settings, setSettings] = useState<HospitalSettings | null>(null);
  const [saving, setSaving] = useState(false);

  const { data, isLoading, error, refetch } = useApiQuery(
    () => hospitalAdminService.getSettings(),
    [],
  );

  useEffect(() => {
    if (data) setSettings(data);
  }, [data]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const updated = await hospitalAdminService.updateSettings(settings);
      setSettings(updated);
      toast({ variant: 'success', title: 'Hospital settings saved' });
    } catch {
      toast({ variant: 'error', title: 'Unable to save hospital settings' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hospital Settings"
        description="Configure facility-level scheduling policies, telehealth support, and operational alerts."
      />

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={!settings}
        emptyTitle="Hospital settings unavailable"
        emptyDescription="Operational preferences could not be loaded."
        onRetry={() => void refetch()}
      >
        {settings && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Scheduling &amp; Notification Policies</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSave} className="space-y-4">
                {[
                  {
                    key: 'autoConfirmAppointments' as const,
                    label: 'Auto-Confirm Slot Bookings',
                    desc: 'Automatically confirm appointments booked inside published doctor slots.',
                  },
                  {
                    key: 'allowTelehealth' as const,
                    label: 'Enable Telehealth Visits',
                    desc: 'Allow hospital departments to offer remote video consultations.',
                  },
                  {
                    key: 'notifyOnNewAppointmentRequest' as const,
                    label: 'Notify Coordinators on New Requests',
                    desc: 'Send alerts to hospital scheduling staff when new requests arrive.',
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

                <div className="grid gap-4 sm:grid-cols-2 pt-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="hs-slot">Default Slot Duration (minutes)</Label>
                    <Input
                      id="hs-slot"
                      type="number"
                      min={10}
                      max={120}
                      value={settings.defaultSlotDurationMinutes}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          defaultSlotDurationMinutes: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="hs-cancel">Cancellation Window (hours)</Label>
                    <Input
                      id="hs-cancel"
                      type="number"
                      min={1}
                      max={72}
                      value={settings.cancellationWindowHours}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          cancellationWindowHours: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>

                <Button type="submit" variant="secondary" isLoading={saving}>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  Save Hospital Settings
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </ServiceState>
    </div>
  );
}
