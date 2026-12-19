import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Save } from 'lucide-react';
import { hospitalAdminService } from '@/services/api/hospitalAdminService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { ApiError } from '@/types/common';
import type { Hospital } from '@/types/healthcare';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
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
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';

const hospitalProfileSchema = z.object({
  name: z.string().min(2, 'Hospital name is required'),
  type: z.enum(['GENERAL', 'SPECIALTY', 'TEACHING', 'CLINIC', 'DIAGNOSTIC_CENTER']),
  addressLine: z.string().min(4, 'Address is required'),
  city: z.string().min(2, 'City is required'),
  state: z.string().min(2, 'State is required'),
  postalCode: z.string().optional(),
  phone: z.string().min(7, 'Phone is required'),
  email: z.string().email('Valid email required').optional().or(z.literal('')),
  website: z.string().optional(),
  operatingHours: z.string().optional(),
  specialtiesText: z.string().optional(),
  description: z.string().optional(),
  emergencyAvailable: z.boolean(),
  telehealthSupported: z.boolean(),
});

type HospitalFormValues = z.infer<typeof hospitalProfileSchema>;

export function HospitalProfilePage() {
  const { toast } = useToast();
  const [saveError, setSaveError] = useState<string | null>(null);

  const {
    data: hospital,
    isLoading,
    error,
    refetch,
    setData,
  } = useApiQuery(() => hospitalAdminService.getHospitalProfile(), []);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<HospitalFormValues>({
    resolver: zodResolver(hospitalProfileSchema),
    defaultValues: {
      type: 'GENERAL',
      emergencyAvailable: false,
      telehealthSupported: false,
    },
  });

  useEffect(() => {
    if (!hospital) return;
    reset({
      name: hospital.name,
      type: hospital.type,
      addressLine: hospital.addressLine,
      city: hospital.city,
      state: hospital.state,
      postalCode: hospital.postalCode || '',
      phone: hospital.phone,
      email: hospital.email || '',
      website: hospital.website || '',
      operatingHours: hospital.operatingHours || '',
      specialtiesText: hospital.specialties.join(', '),
      description: hospital.description || '',
      emergencyAvailable: hospital.emergencyAvailable,
      telehealthSupported: Boolean(hospital.telehealthSupported),
    });
  }, [hospital, reset]);

  const typeValue = watch('type');
  const emergencyAvailable = Boolean(watch('emergencyAvailable'));
  const telehealthSupported = Boolean(watch('telehealthSupported'));

  const onSubmit = async (values: HospitalFormValues) => {
    setSaveError(null);
    try {
      const updated = await hospitalAdminService.updateHospitalProfile({
        name: values.name,
        type: values.type as Hospital['type'],
        addressLine: values.addressLine,
        city: values.city,
        state: values.state,
        postalCode: values.postalCode || undefined,
        phone: values.phone,
        email: values.email || undefined,
        website: values.website || undefined,
        operatingHours: values.operatingHours || undefined,
        specialties: (values.specialtiesText || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        description: values.description || undefined,
        emergencyAvailable: values.emergencyAvailable,
        telehealthSupported: values.telehealthSupported,
      });
      setData(updated);
      toast({ variant: 'success', title: 'Hospital profile updated' });
    } catch (err) {
      const apiErr = err as ApiError;
      setSaveError(apiErr.message || 'Unable to update hospital profile.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hospital Profile"
        description="Maintain public facility details, specialties, operating hours, and emergency care capabilities."
        actions={hospital && <StatusBadge status={hospital.verificationStatus} />}
      />

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={!hospital}
        emptyTitle="Hospital profile unavailable"
        emptyDescription="Facility profile details could not be loaded."
        onRetry={() => void refetch()}
      >
        {hospital && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Facility Directory Information</CardTitle>
              <CardDescription>
                Accreditation ID: {hospital.accreditationNumber || 'Pending review'}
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
                    <Label htmlFor="hp-name">Hospital / Clinic Name</Label>
                    <Input id="hp-name" {...register('name')} />
                    {errors.name && (
                      <p className="text-xs text-red-600">{errors.name.message}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label>Facility Type</Label>
                    <Select
                      value={typeValue}
                      onValueChange={(v) =>
                        setValue('type', v as HospitalFormValues['type'], {
                          shouldValidate: true,
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="GENERAL">General Hospital</SelectItem>
                        <SelectItem value="SPECIALTY">Specialty Center</SelectItem>
                        <SelectItem value="TEACHING">Teaching Hospital</SelectItem>
                        <SelectItem value="CLINIC">Outpatient Clinic</SelectItem>
                        <SelectItem value="DIAGNOSTIC_CENTER">Diagnostic Center</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-4">
                  <div className="sm:col-span-2 space-y-1.5">
                    <Label htmlFor="hp-addr">Street Address</Label>
                    <Input id="hp-addr" {...register('addressLine')} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="hp-city">City</Label>
                    <Input id="hp-city" {...register('city')} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="hp-state">State</Label>
                    <Input id="hp-state" {...register('state')} />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="hp-phone">Main Phone</Label>
                    <Input id="hp-phone" {...register('phone')} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="hp-email">Public Contact Email</Label>
                    <Input id="hp-email" type="email" {...register('email')} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="hp-hours">Operating Hours</Label>
                    <Input
                      id="hp-hours"
                      placeholder="Mon–Sun, 24 Hours"
                      {...register('operatingHours')}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="hp-specs">Medical Specialties (comma-separated)</Label>
                  <Input
                    id="hp-specs"
                    placeholder="Cardiology, Neurology, Orthopedics"
                    {...register('specialtiesText')}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="hp-desc">Facility Overview</Label>
                  <Textarea id="hp-desc" rows={3} {...register('description')} />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex items-center justify-between rounded-lg border border-border p-3.5">
                    <div>
                      <p className="text-sm font-medium text-navy-900">24/7 Emergency Services</p>
                      <p className="text-xs text-muted-foreground">
                        Highlight emergency department availability in search.
                      </p>
                    </div>
                    <Switch
                      checked={emergencyAvailable}
                      onCheckedChange={(c) => setValue('emergencyAvailable', c)}
                    />
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-border p-3.5">
                    <div>
                      <p className="text-sm font-medium text-navy-900">Telehealth Enabled</p>
                      <p className="text-xs text-muted-foreground">
                        Clinicians can offer remote video visits.
                      </p>
                    </div>
                    <Switch
                      checked={telehealthSupported}
                      onCheckedChange={(c) => setValue('telehealthSupported', c)}
                    />
                  </div>
                </div>

                <Button type="submit" variant="secondary" isLoading={isSubmitting}>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  Save Hospital Profile
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </ServiceState>
    </div>
  );
}
