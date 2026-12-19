import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Save } from 'lucide-react';
import { doctorService } from '@/services/api/doctorService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { ApiError } from '@/types/common';
import type { ConsultationMode } from '@/types/healthcare';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';

const profileSchema = z.object({
  fullName: z.string().min(2, 'Full name is required'),
  specialty: z.string().min(2, 'Specialty is required'),
  qualifications: z.string().min(2, 'Qualifications are required'),
  yearsOfExperience: z.coerce.number().min(0).max(70),
  city: z.string().optional(),
  bio: z.string().optional(),
  languagesText: z.string().optional(),
  consultationFee: z.coerce.number().min(0).optional().or(z.literal('')),
  acceptingNewPatients: z.boolean(),
  inPerson: z.boolean(),
  telehealth: z.boolean(),
});

type ProfileFormValues = z.infer<typeof profileSchema>;

export function DoctorProfileManagementPage() {
  const { toast } = useToast();
  const [saveError, setSaveError] = useState<string | null>(null);

  const {
    data: profile,
    isLoading,
    error,
    refetch,
    setData,
  } = useApiQuery(() => doctorService.getProfile(), []);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      acceptingNewPatients: true,
      inPerson: true,
      telehealth: false,
    },
  });

  useEffect(() => {
    if (!profile) return;
    reset({
      fullName: profile.fullName ?? '',
      specialty: profile.specialty,
      qualifications: profile.qualifications ?? '',
      yearsOfExperience: profile.yearsOfExperience,
      city: profile.city || '',
      bio: profile.bio || '',
      languagesText: (profile.languages || []).join(', '),
      consultationFee: profile.consultationFee ?? '',
      acceptingNewPatients: profile.acceptingNewPatients,
      inPerson: profile.consultationModes.includes('IN_PERSON'),
      telehealth: profile.consultationModes.includes('TELEHEALTH'),
    });
  }, [profile, reset]);

  const acceptingNewPatients = Boolean(watch('acceptingNewPatients'));
  const inPerson = Boolean(watch('inPerson'));
  const telehealth = Boolean(watch('telehealth'));

  const onSubmit = async (values: ProfileFormValues) => {
    setSaveError(null);
    const consultationModes: ConsultationMode[] = [];
    if (values.inPerson) consultationModes.push('IN_PERSON');
    if (values.telehealth) consultationModes.push('TELEHEALTH');
    if (consultationModes.length === 0) {
      setSaveError('Select at least one consultation mode.');
      return;
    }

    try {
      const updated = await doctorService.updateProfile({
        fullName: values.fullName,
        specialty: values.specialty,
        qualifications: values.qualifications,
        yearsOfExperience: values.yearsOfExperience,
        city: values.city || undefined,
        bio: values.bio || undefined,
        languages: (values.languagesText || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        consultationFee: typeof values.consultationFee === 'number' ? values.consultationFee : undefined,
        acceptingNewPatients: values.acceptingNewPatients,
        consultationModes,
      });
      setData(updated);
      toast({ variant: 'success', title: 'Clinician profile updated' });
    } catch (err) {
      const apiErr = err as ApiError;
      setSaveError(apiErr.message || 'Unable to update clinician profile.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profile Management"
        description="Manage your public clinician profile, consultation modes, and patient intake status."
        actions={profile && <StatusBadge status={profile.verificationStatus} />}
      />

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={!profile}
        emptyTitle="Clinician profile unavailable"
        emptyDescription="Your doctor profile could not be retrieved."
        onRetry={() => void refetch()}
      >
        {profile && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Clinical Credentials &amp; Bio</CardTitle>
              <CardDescription>
                Medical License: {profile.medicalLicenseNumber || 'Pending'} &middot;{' '}
                {profile.licensingAuthority || 'Licensing board'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {saveError && (
                <Alert variant="destructive" className="mb-4">
                  <AlertDescription>{saveError}</AlertDescription>
                </Alert>
              )}

              <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-name">Full Name</Label>
                    <Input id="dp-name" {...register('fullName')} />
                    {errors.fullName && (
                      <p className="text-xs text-red-600">{errors.fullName.message}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-spec">Primary Specialty</Label>
                    <Input id="dp-spec" {...register('specialty')} />
                    {errors.specialty && (
                      <p className="text-xs text-red-600">{errors.specialty.message}</p>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-qual">Qualifications</Label>
                    <Input id="dp-qual" {...register('qualifications')} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-exp">Years of Experience</Label>
                    <Input id="dp-exp" type="number" {...register('yearsOfExperience')} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-fee">Consultation Fee ($)</Label>
                    <Input id="dp-fee" type="number" step="0.01" {...register('consultationFee')} />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-city">City</Label>
                    <Input id="dp-city" {...register('city')} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-lang">Languages (comma-separated)</Label>
                    <Input id="dp-lang" placeholder="English, Spanish" {...register('languagesText')} />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="dp-bio">Clinical Biography</Label>
                  <Textarea id="dp-bio" rows={4} {...register('bio')} />
                </div>

                <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Consultation Modes</Label>
                    <div className="flex flex-wrap gap-4 pt-1">
                      <label className="flex cursor-pointer items-center gap-2 text-sm">
                        <Checkbox
                          checked={inPerson}
                          onCheckedChange={(c) => setValue('inPerson', Boolean(c))}
                        />
                        <span>In-Person Visits</span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 text-sm">
                        <Checkbox
                          checked={telehealth}
                          onCheckedChange={(c) => setValue('telehealth', Boolean(c))}
                        />
                        <span>Telehealth Video</span>
                      </label>
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-border p-3.5">
                    <div>
                      <p className="text-sm font-medium text-navy-900">Accepting New Patients</p>
                      <p className="text-xs text-muted-foreground">
                        Enable patients to discover and book new visits.
                      </p>
                    </div>
                    <Switch
                      checked={acceptingNewPatients}
                      onCheckedChange={(c) => setValue('acceptingNewPatients', c)}
                    />
                  </div>
                </div>

                <Button type="submit" variant="secondary" isLoading={isSubmitting}>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  Save Clinician Profile
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </ServiceState>
    </div>
  );
}
