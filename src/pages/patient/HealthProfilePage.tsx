import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { HeartPulse, Save } from 'lucide-react';
import { patientService } from '@/services/api/patientService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { ApiError } from '@/types/common';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
    formState: { isSubmitting },
  } = useForm<HealthProfileFormValues>({
    resolver: zodResolver(healthProfileSchema),
  });

  useEffect(() => {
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
  }, [profile, reset]);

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
            <Card>
              <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <HeartPulse className="h-6 w-6 text-teal-600" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold text-navy-900">Profile Completeness</p>
                    <p className="text-xs text-muted-foreground">
                      Complete fields to improve triage safety and clinician preparation.
                    </p>
                  </div>
                </div>
                <div className="w-full sm:w-56 space-y-1">
                  <div className="flex justify-between text-xs font-medium">
                    <span>Completion</span>
                    <span>{profile.completionPercentage ?? 0}%</span>
                  </div>
                  <Progress value={profile.completionPercentage ?? 0} />
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Clinical Baseline &amp; Emergency Contact</CardTitle>
              <CardDescription>
                Separate multiple allergies, chronic conditions, or medications with commas.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {saveError && (
                <Alert variant="destructive" className="mb-4">
                  <AlertDescription>{saveError}</AlertDescription>
                </Alert>
              )}

              <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="hp-blood">Blood Group</Label>
                    <Input id="hp-blood" placeholder="e.g., O+" {...register('bloodGroup')} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="hp-height">Height (cm)</Label>
                    <Input id="hp-height" type="number" step="0.1" {...register('heightCm')} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="hp-weight">Weight (kg)</Label>
                    <Input id="hp-weight" type="number" step="0.1" {...register('weightKg')} />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="hp-allergies">Allergies (comma-separated)</Label>
                  <Input
                    id="hp-allergies"
                    placeholder="e.g., Penicillin, Peanuts"
                    {...register('allergiesText')}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="hp-conditions">Chronic Conditions (comma-separated)</Label>
                  <Input
                    id="hp-conditions"
                    placeholder="e.g., Asthma, Hypertension"
                    {...register('chronicConditionsText')}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="hp-meds">Current Medications (comma-separated)</Label>
                  <Input
                    id="hp-meds"
                    placeholder="e.g., Lisinopril 10mg, Vitamin D3"
                    {...register('currentMedicationsText')}
                  />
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

                <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="hp-ec-name">Emergency Contact Name</Label>
                    <Input id="hp-ec-name" {...register('emergencyContactName')} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="hp-ec-phone">Emergency Contact Phone</Label>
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
                </div>

                <Button type="submit" variant="secondary" isLoading={isSubmitting}>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  Save Health Profile
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </ServiceState>
    </div>
  );
}
