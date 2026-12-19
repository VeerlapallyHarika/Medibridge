import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { FileText, Save } from 'lucide-react';
import { doctorService } from '@/services/api/doctorService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { ApiError } from '@/types/common';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';
import { formatDateTime } from '@/lib/utils';

const noteSchema = z.object({
  appointmentId: z.string().min(1, 'Select an appointment'),
  subjective: z.string().min(5, 'Subjective notes are required'),
  objective: z.string().min(5, 'Objective observations are required'),
  assessment: z.string().min(5, 'Clinical assessment is required'),
  plan: z.string().min(5, 'Treatment / follow-up plan is required'),
  followUpRecommended: z.boolean(),
  followUpDate: z.string().optional(),
});

type NoteFormValues = z.infer<typeof noteSchema>;

export function ConsultationNotesPage() {
  const { appointmentId: routeAppointmentId } = useParams();
  const { toast } = useToast();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const appointmentsQuery = useApiQuery(() => doctorService.getAppointments(), []);
  const notesQuery = useApiQuery(
    () => doctorService.getConsultationNotes(routeAppointmentId),
    [routeAppointmentId],
  );

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<NoteFormValues>({
    resolver: zodResolver(noteSchema),
    defaultValues: {
      appointmentId: routeAppointmentId || '',
      followUpRecommended: false,
    },
  });

  const selectedAppointmentId = watch('appointmentId');
  const followUpRecommended = Boolean(watch('followUpRecommended'));
  const appointments = appointmentsQuery.data ?? [];
  const selectedAppointment = appointments.find((a) => a.id === selectedAppointmentId);

  useEffect(() => {
    if (routeAppointmentId) {
      setValue('appointmentId', routeAppointmentId);
    }
  }, [routeAppointmentId, setValue]);

  const onSubmit = async (values: NoteFormValues) => {
    setSubmitError(null);
    if (!selectedAppointment) {
      setSubmitError('Select a valid appointment record first.');
      return;
    }

    try {
      await doctorService.saveConsultationNote({
        appointmentId: values.appointmentId,
        patientId: selectedAppointment.patientId,
        patientName: selectedAppointment.patientName,
        subjective: values.subjective,
        objective: values.objective,
        assessment: values.assessment,
        plan: values.plan,
        followUpRecommended: values.followUpRecommended,
        followUpDate: values.followUpDate || undefined,
      });
      toast({ variant: 'success', title: 'Consultation note saved' });
      reset({ appointmentId: values.appointmentId, followUpRecommended: false });
      await notesQuery.refetch();
    } catch (err) {
      const apiErr = err as ApiError;
      setSubmitError(apiErr.message || 'Unable to save consultation note.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Consultation Notes"
        description="Document structured SOAP clinical notes and follow-up plans for authorized consultations."
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle className="text-lg">Record Clinical Note (SOAP)</CardTitle>
            <CardDescription>
              Associate structured clinical documentation with a confirmed or completed appointment.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {submitError && (
              <Alert variant="destructive" className="mb-4">
                <AlertDescription>{submitError}</AlertDescription>
              </Alert>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Appointment</Label>
                <Select
                  value={selectedAppointmentId}
                  onValueChange={(v) => setValue('appointmentId', v, { shouldValidate: true })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select patient appointment..." />
                  </SelectTrigger>
                  <SelectContent>
                    {appointments.map((apt) => (
                      <SelectItem key={apt.id} value={apt.id}>
                        {apt.patientName} — {formatDateTime(apt.scheduledAt)} ({apt.status})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.appointmentId && (
                  <p className="text-xs text-red-600">{errors.appointmentId.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cn-subj">Subjective (Patient Symptoms &amp; History)</Label>
                <Textarea id="cn-subj" rows={3} {...register('subjective')} />
                {errors.subjective && (
                  <p className="text-xs text-red-600">{errors.subjective.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cn-obj">Objective (Exam Findings &amp; Reviewed Reports)</Label>
                <Textarea id="cn-obj" rows={3} {...register('objective')} />
                {errors.objective && (
                  <p className="text-xs text-red-600">{errors.objective.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cn-assess">Assessment</Label>
                <Textarea id="cn-assess" rows={2} {...register('assessment')} />
                {errors.assessment && (
                  <p className="text-xs text-red-600">{errors.assessment.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cn-plan">Care Plan &amp; Instructions</Label>
                <Textarea id="cn-plan" rows={3} {...register('plan')} />
                {errors.plan && <p className="text-xs text-red-600">{errors.plan.message}</p>}
              </div>

              <div className="flex flex-wrap items-center gap-4 border-t border-border pt-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={followUpRecommended}
                    onCheckedChange={(c) => setValue('followUpRecommended', Boolean(c))}
                  />
                  <span>Follow-up visit recommended</span>
                </label>
                {followUpRecommended && (
                  <Input
                    type="date"
                    className="w-48"
                    {...register('followUpDate')}
                    aria-label="Recommended follow-up date"
                  />
                )}
              </div>

              <Button type="submit" variant="secondary" isLoading={isSubmitting}>
                <Save className="h-4 w-4" aria-hidden="true" />
                Save Consultation Note
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-base">Saved Consultation Notes</CardTitle>
          </CardHeader>
          <CardContent>
            <ServiceState
              isLoading={notesQuery.isLoading}
              error={notesQuery.error}
              isEmpty={(notesQuery.data ?? []).length === 0}
              emptyIcon={FileText}
              emptyTitle="No consultation notes recorded"
              emptyDescription="Saved SOAP notes will appear here once documented."
              onRetry={() => void notesQuery.refetch()}
            >
              <div className="space-y-3">
                {(notesQuery.data ?? []).map((note) => (
                  <div key={note.id} className="rounded-lg border border-border p-3.5 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-navy-900">
                        {note.patientName || `Patient ${note.patientId}`}
                      </span>
                      <span className="text-muted-foreground">
                        {formatDateTime(note.createdAt)}
                      </span>
                    </div>
                    <p className="text-navy-800">
                      <strong>Assessment:</strong> {note.assessment}
                    </p>
                    <p className="text-muted-foreground">
                      <strong>Plan:</strong> {note.plan}
                    </p>
                  </div>
                ))}
              </div>
            </ServiceState>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
