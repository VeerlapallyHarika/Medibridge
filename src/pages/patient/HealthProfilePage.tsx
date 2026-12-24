import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Activity, HeartPulse, Phone, RotateCcw, Save, ShieldAlert } from 'lucide-react';
import { patientService } from '@/services/api/patientService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { ApiError } from '@/types/common';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';

const healthProfileSchema = z.object({
  bloodGroup: z.string().optional(),
  heightCm: z.coerce.number().min(30).max(260).optional().or(z.literal('')),
  weightKg: z.coerce.number().min(1).max(400).optional().or(z.literal('')),
  allergiesText: z.string().optional(),
  chronicConditionsText: z.string().optional(),
  currentMedicationsText: z.string().optional(),
  surgicalHistory: z.string().optional(),
  emergencyContactName: z.string().optional(),
  emergencyContactPhone: z.string().optional(),
  emergencyContactRelation: z.string().optional(),
});

type HealthProfileFormValues = z.infer<typeof healthProfileSchema>;

const splitList = (text?: string): string[] =>
  (text || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

function ChipPreview({ items, variant = 'outline' }: { items: string[]; variant?: 'outline' | 'secondary' }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5 pt-1">
      {items.map((item, idx) => (
        <Badge key={`${item}-${idx}`} variant={variant} className="text-[11px] font-normal">
          {item}
        </Badge>
      ))}
    </div>
  );
}

export function HealthProfilePage() {
  const { toast } = useToast();
  const [saveError, setSaveError] = useState<string | null>(null);

  const {
    data: profile,
    isLoading,
    error,
    refetch,
    setData,
  } = useApiQuery(() => patientService.getHealthProfile(), []);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { isSubmitting, isDirty, errors },
  } = useForm<HealthProfileFormValues>({
    resolver: zodResolver(healthProfileSchema),
  });

  const allergiesPreview = splitList(watch('allergiesText'));
  const conditionsPreview = splitList(watch('chronicConditionsText'));
  const medsPreview = splitList(watch('currentMedicationsText'));

  const resetFromProfile = () => {
    if (!profile) return;
    reset({
      bloodGroup: profile.bloodGroup || '',
      heightCm: profile.heightCm ?? '',
      weightKg: profile.weightKg ?? '',
      allergiesText: profile.allergies.join(', '),
      chronicConditionsText: profile.chronicConditions.join(', '),
      currentMedicationsText: profile.currentMedications.join(', '),
      surgicalHistory: profile.surgicalHistory || '',
      emergencyContactName: profile.emergencyContactName || '',
      emergencyContactPhone: profile.emergencyContactPhone || '',
      emergencyContactRelation: profile.emergencyContactRelation || '',
    });
  };

  useEffect(() => {
    resetFromProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  const onSubmit = async (values: HealthProfileFormValues) => {
    setSaveError(null);
    try {
      const updated = await patientService.updateHealthProfile({
        bloodGroup: values.bloodGroup || undefined,
        heightCm: typeof values.heightCm === 'number' ? values.heightCm : null,
        weightKg: typeof values.weightKg === 'number' ? values.weightKg : null,
        allergies: splitList(values.allergiesText),
        chronicConditions: splitList(values.chronicConditionsText),
        currentMedications: splitList(values.currentMedicationsText),
        surgicalHistory: values.surgicalHistory || undefined,
        emergencyContactName: values.emergencyContactName || undefined,
        emergencyContactPhone: values.emergencyContactPhone || undefined,
        emergencyContactRelation: values.emergencyContactRelation || undefined,
      });
      setData(updated);
      toast({ variant: 'success', title: 'Health profile saved' });
    } catch (err) {
      const apiErr = err as ApiError;
      setSaveError(apiErr.message || 'Unable to save health profile.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', href: '/patient/dashboard' },
          { label: 'Health Profile' },
        ]}
        title="Health Profile"
        description="Maintain accurate baseline medical context and emergency contacts for consultations and AI guidance."
      />

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={false}
        onRetry={() => void refetch()}
      >
        <div className="space-y-6">
          {profile && (
            <Card className="rounded-2xl border-teal-200/80 bg-teal-50/30">
              <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm">
                    <HeartPulse className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-navy-900">Profile Completeness</p>
                    <p className="text-xs text-muted-foreground">
                      Complete fields to improve triage safety and clinician preparation.
                    </p>
                  </div>
                </div>
                <div className="w-full space-y-1.5 sm:w-60">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-navy-700">Completion</span>
                    <span className="text-teal-800">{profile.completionPercentage ?? 0}%</span>
                  </div>
                  <Progress value={profile.completionPercentage ?? 0} className="h-2" />
                </div>
              </CardContent>
            </Card>
          )}

          {saveError && (
            <Alert variant="destructive">
              <AlertDescription>{saveError}</AlertDescription>
            </Alert>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
            {/* Vitals & Baseline */}
            <Card className="rounded-2xl border-border/80">
              <CardHeader className="pb-4">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Activity className="h-4 w-4 text-teal-600" aria-hidden="true" />
                  Vitals &amp; Baseline
                </CardTitle>
                <CardDescription>
                  Basic measurements used during clinical intake.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="hp-blood">Blood Group</Label>
                  <Input id="hp-blood" placeholder="e.g., O+" {...register('bloodGroup')} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="hp-height">Height (cm)</Label>
                  <Input id="hp-height" type="number" step="0.1" {...register('heightCm')} />
                  {errors.heightCm && (
                    <p className="text-xs text-red-600">{errors.heightCm.message}</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="hp-weight">Weight (kg)</Label>
                  <Input id="hp-weight" type="number" step="0.1" {...register('weightKg')} />
                  {errors.weightKg && (
                    <p className="text-xs text-red-600">{errors.weightKg.message}</p>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Medical History */}
            <Card className="rounded-2xl border-border/80">
              <CardHeader className="pb-4">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShieldAlert className="h-4 w-4 text-teal-600" aria-hidden="true" />
                  Medical History
                </CardTitle>
                <CardDescription>
                  Separate multiple allergies, chronic conditions, or medications with commas.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="space-y-1.5">
                  <Label htmlFor="hp-allergies">Allergies</Label>
                  <Input
                    id="hp-allergies"
                    placeholder="e.g., Penicillin, Peanuts"
                    {...register('allergiesText')}
                  />
                  <ChipPreview items={allergiesPreview} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="hp-conditions">Chronic Conditions</Label>
                  <Input
                    id="hp-conditions"
                    placeholder="e.g., Asthma, Hypertension"
                    {...register('chronicConditionsText')}
                  />
                  <ChipPreview items={conditionsPreview} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="hp-meds">Current Medications</Label>
                  <Input
                    id="hp-meds"
                    placeholder="e.g., Lisinopril 10mg, Vitamin D3"
                    {...register('currentMedicationsText')}
                  />
                  <ChipPreview items={medsPreview} variant="secondary" />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="hp-surgical">Surgical History</Label>
                  <Textarea
                    id="hp-surgical"
                    rows={3}
                    placeholder="List prior procedures and approximate years..."
                    {...register('surgicalHistory')}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Emergency Contact */}
            <Card className="rounded-2xl border-border/80">
              <CardHeader className="pb-4">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Phone className="h-4 w-4 text-teal-600" aria-hidden="true" />
                  Emergency Contact
                </CardTitle>
                <CardDescription>
                  Someone clinicians can reach in case of urgent care needs.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="hp-ec-name">Contact Name</Label>
                  <Input id="hp-ec-name" {...register('emergencyContactName')} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="hp-ec-phone">Phone Number</Label>
                  <Input id="hp-ec-phone" type="tel" {...register('emergencyContactPhone')} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="hp-ec-rel">Relationship</Label>
                  <Input
                    id="hp-ec-rel"
                    placeholder="Spouse, Parent, Sibling"
                    {...register('emergencyContactRelation')}
                  />
                </div>
              </CardContent>
            </Card>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button type="submit" variant="secondary" isLoading={isSubmitting}>
                <Save className="h-4 w-4" aria-hidden="true" />
                Save Health Profile
              </Button>
              {isDirty && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSubmitting}
                  onClick={resetFromProfile}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Cancel Changes
                </Button>
              )}
            </div>
          </form>
        </div>
      </ServiceState>
    </div>
  );
}
