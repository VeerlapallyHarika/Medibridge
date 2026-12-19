import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Plus, Search, Stethoscope } from 'lucide-react';
import { hospitalAdminService } from '@/services/api/hospitalAdminService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { ApiError } from '@/types/common';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';

const inviteSchema = z.object({
  fullName: z.string().min(2, 'Doctor name is required'),
  email: z.string().email('Valid email is required'),
  specialty: z.string().min(2, 'Specialty is required'),
  medicalLicenseNumber: z.string().min(4, 'License number is required'),
  departmentId: z.string().optional(),
});

type InviteFormValues = z.infer<typeof inviteSchema>;

export function DoctorManagementPage() {
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const { toast } = useToast();

  const doctorsQuery = useApiQuery(
    () => hospitalAdminService.getDoctors({ query: appliedQuery || undefined }),
    [appliedQuery],
  );
  const departmentsQuery = useApiQuery(() => hospitalAdminService.getDepartments(), []);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<InviteFormValues>({
    resolver: zodResolver(inviteSchema),
  });

  const departmentId = watch('departmentId') || 'NONE';

  const onInviteSubmit = async (values: InviteFormValues) => {
    try {
      await hospitalAdminService.inviteDoctor({
        ...values,
        departmentId: values.departmentId === 'NONE' ? undefined : values.departmentId,
      });
      toast({ variant: 'success', title: 'Clinician invitation sent' });
      setInviteOpen(false);
      reset();
      await doctorsQuery.refetch();
    } catch (err) {
      const apiErr = err as ApiError;
      toast({
        variant: 'error',
        title: 'Invitation failed',
        description: apiErr.message || 'Could not invite doctor.',
      });
    }
  };

  const handleAssignDepartment = async (doctorId: string, newDeptId: string) => {
    try {
      await hospitalAdminService.updateDoctorAffiliation(doctorId, {
        departmentId: newDeptId === 'NONE' ? undefined : newDeptId,
      });
      toast({ variant: 'success', title: 'Department assignment updated' });
      await doctorsQuery.refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to update department assignment' });
    }
  };

  const doctors = doctorsQuery.data ?? [];
  const departments = departmentsQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Doctor Management"
        description="Invite verified clinicians, assign departments, and review credential status."
        actions={
          <Button variant="secondary" size="sm" onClick={() => setInviteOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Invite Clinician
          </Button>
        }
      />

      <Card>
        <CardContent className="p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(query);
            }}
            className="flex gap-2.5"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search affiliated doctors by name or specialty..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <Button type="submit" variant="outline">
              Search
            </Button>
          </form>
        </CardContent>
      </Card>

      <ServiceState
        isLoading={doctorsQuery.isLoading}
        error={doctorsQuery.error}
        isEmpty={doctors.length === 0}
        emptyIcon={Stethoscope}
        emptyTitle="No affiliated doctors yet"
        emptyDescription="Invite licensed clinicians to associate them with your hospital departments."
        emptyAction={
          <Button variant="secondary" size="sm" onClick={() => setInviteOpen(true)}>
            Invite Clinician
          </Button>
        }
        onRetry={() => void doctorsQuery.refetch()}
      >
        <div className="space-y-3">
          {doctors.map((doc) => (
            <Card key={doc.id}>
              <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-navy-900">{doc.fullName}</h3>
                    <StatusBadge status={doc.verificationStatus} />
                  </div>
                  <p className="text-xs font-medium text-teal-700">{doc.specialty}</p>
                  <p className="text-xs text-muted-foreground">
                    {doc.qualifications} &middot; License: {doc.medicalLicenseNumber || 'On file'}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <div className="w-52">
                    <Select
                      value={doc.departmentId || 'NONE'}
                      onValueChange={(val) => void handleAssignDepartment(doc.id, val)}
                    >
                      <SelectTrigger aria-label="Assign department">
                        <SelectValue placeholder="Assign department" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="NONE">Unassigned</SelectItem>
                        {departments.map((dept) => (
                          <SelectItem key={dept.id} value={dept.id}>
                            {dept.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </ServiceState>

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite Clinician to Hospital</DialogTitle>
            <DialogDescription>
              Send an onboarding link to affiliate a licensed doctor with your facility.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit(onInviteSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="inv-name">Doctor Full Name</Label>
              <Input id="inv-name" {...register('fullName')} />
              {errors.fullName && (
                <p className="text-xs text-red-600">{errors.fullName.message}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inv-email">Professional Email</Label>
              <Input id="inv-email" type="email" {...register('email')} />
              {errors.email && <p className="text-xs text-red-600">{errors.email.message}</p>}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="inv-spec">Specialty</Label>
                <Input id="inv-spec" {...register('specialty')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="inv-lic">License Number</Label>
                <Input id="inv-lic" {...register('medicalLicenseNumber')} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Department (Optional)</Label>
              <Select
                value={departmentId}
                onValueChange={(v) => setValue('departmentId', v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select department" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">Unassigned</SelectItem>
                  {departments.map((dept) => (
                    <SelectItem key={dept.id} value={dept.id}>
                      {dept.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="secondary" isLoading={isSubmitting}>
                Send Invitation
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
