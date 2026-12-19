import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { platformAdminService } from '@/services/api/platformAdminService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { PlatformSettings } from '@/types/admin';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';

export function PlatformSettingsPage() {
  const { toast } = useToast();
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [saving, setSaving] = useState(false);

  const { data, isLoading, error, refetch } = useApiQuery(
    () => platformAdminService.getPlatformSettings(),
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
      await platformAdminService.updatePlatformSettings(settings);
      toast({ variant: 'success', title: 'Platform settings saved' });
    } catch {
      toast({ variant: 'error', title: 'Unable to save platform settings' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform Settings"
        description="Control global AI feature availability, verification enforcement, upload limits, and audit retention."
      />

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={!settings}
        emptyTitle="Platform settings unavailable"
        emptyDescription="Global platform configuration could not be retrieved."
        onRetry={() => void refetch()}
      >
        {settings && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Global Governance &amp; Feature Controls</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSave} className="space-y-4">
                {[
                  {
                    key: 'symptomAssistantEnabled' as const,
                    label: 'Enable AI Symptom Assistant',
                    desc: 'Allow authenticated patients to run guided symptom navigation.',
                  },
                  {
                    key: 'reportAnalyzerEnabled' as const,
                    label: 'Enable Medical Report Analyzer',
                    desc: 'Allow PDF medical report extraction and plain-language summaries.',
                  },
                  {
                    key: 'requireDoctorVerificationBeforeBooking' as const,
                    label: 'Require Doctor Verification Before Discovery',
                    desc: 'Only verified clinicians appear in public search and booking.',
                  },
                  {
                    key: 'requireHospitalVerificationBeforeListing' as const,
                    label: 'Require Hospital Verification Before Listing',
                    desc: 'Only verified hospitals appear in public directories.',
                  },
                  {
                    key: 'maintenanceMode' as const,
                    label: 'Platform Maintenance Mode',
                    desc: 'Temporarily restrict non-admin portal mutations during scheduled maintenance.',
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
                    <Label htmlFor="ps-size">Max PDF Upload Size (MB)</Label>
                    <Input
                      id="ps-size"
                      type="number"
                      min={1}
                      max={50}
                      value={settings.maxReportUploadSizeMb}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          maxReportUploadSizeMb: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ps-ret">Audit Log Retention (days)</Label>
                    <Input
                      id="ps-ret"
                      type="number"
                      min={30}
                      max={3650}
                      value={settings.auditRetentionDays}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          auditRetentionDays: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="ps-banner">Emergency Guidance Banner Text</Label>
                  <Textarea
                    id="ps-banner"
                    rows={2}
                    value={settings.emergencyBannerText || ''}
                    onChange={(e) =>
                      setSettings({ ...settings, emergencyBannerText: e.target.value })
                    }
                  />
                </div>

                <Button type="submit" variant="secondary" isLoading={saving}>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  Save Platform Settings
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </ServiceState>
    </div>
  );
}
