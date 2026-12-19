import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, Calendar, Clock, Info, Stethoscope } from 'lucide-react';
import { publicService } from '@/services/api/publicService';
import { patientService } from '@/services/api/patientService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { ConsultationMode, TimeSlotOption } from '@/types/healthcare';
import type { ApiError } from '@/types/common';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';

const bookingSchema = z.object({
  doctorId: z.string().min(1, 'Select a doctor'),
  hospitalId: z.string().optional(),
  patientName: z.string().min(2, 'Patient name is required'),
  patientContactNumber: z.string().min(7, 'A valid contact number is required').max(40, 'Contact number is too long'),
  mode: z.enum(['IN_PERSON', 'TELEHEALTH']),
  preferredDate: z.string().min(1, 'Select a preferred date'),
  preferredTime: z.string().optional(),
  preferredTimeNote: z.string().max(120).optional(),
  scheduledAt: z.string().optional(),
  reasonForVisit: z.string().min(5, 'Briefly describe the reason for your visit').max(2000),
  notesForDoctor: z.string().max(2000).optional(),
  attachedReportIds: z.array(z.string()).optional(),
});

type BookingFormValues = z.infer<typeof bookingSchema>;

export function AppointmentBookingPage() {
  const { doctorId: routeDoctorId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [slots, setSlots] = useState<TimeSlotOption[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const { data: routeDoctor } = useApiQuery(
    () => publicService.getDoctorById(routeDoctorId!),
    [routeDoctorId],
    Boolean(routeDoctorId),
  );
  const { data: doctorsPage, isLoading: doctorsLoading, error: doctorsError, refetch: refetchDoctors } =
    useApiQuery(() => publicService.searchDoctors({ pageSize: 50 }), []);
  const { data: reportsPage } = useApiQuery(() => patientService.getReports({ pageSize: 20 }), []);
  const { data: healthProfile } = useApiQuery(() => patientService.getHealthProfile(), []);

  const { register, handleSubmit, watch, setValue, formState: { errors, isSubmitting } } = useForm<BookingFormValues>({
    resolver: zodResolver(bookingSchema),
    defaultValues: {
      doctorId: routeDoctorId || '',
      hospitalId: '',
      patientName: '',
      patientContactNumber: '',
      mode: 'IN_PERSON',
      preferredDate: new Date().toISOString().split('T')[0],
      preferredTime: '',
      preferredTimeNote: '',
      scheduledAt: '',
      reasonForVisit: '',
      notesForDoctor: '',
      attachedReportIds: [],
    },
  });

  useEffect(() => {
    if (healthProfile?.fullName) setValue('patientName', healthProfile.fullName);
    if (healthProfile?.emergencyContactPhone && !watch('patientContactNumber')) {
      // don't assume emergency contact is patient's own number; leave empty
    }
  }, [healthProfile, setValue, watch]);

  const selectedDoctorId = watch('doctorId');
  const selectedMode = watch('mode');
  const selectedDate = watch('preferredDate');
  const selectedSlot = watch('scheduledAt');
  const attachedReportIds = watch('attachedReportIds') || [];

  const doctors = doctorsPage?.items ?? [];
  const selectedDoctor = (routeDoctor && routeDoctor.id === selectedDoctorId) ? routeDoctor : (doctors.find((d) => d.id === selectedDoctorId) ?? routeDoctor ?? null);
  const isBookable = Boolean(selectedDoctor?.bookableOnMediBridge && selectedDoctor?.registeredOnMediBridge);
  const isDirectoryOnly = Boolean(selectedDoctor) && !isBookable;

  useEffect(() => {
    if (selectedDoctor?.hospitalId) setValue('hospitalId', selectedDoctor.hospitalId);
  }, [selectedDoctor, setValue]);

  useEffect(() => {
    if (!selectedDoctorId || !selectedDate || !isBookable) {
      setSlots([]);
      setSlotsError(null);
      setSlotsLoading(false);
      return;
    }
    let active = true;
    setSlotsLoading(true);
    setSlotsError(null);
    setValue('scheduledAt', '');
    publicService
      .getDoctorAvailableSlots(selectedDoctorId, selectedDate, selectedMode)
      .then((res) => { if (active) setSlots(res); })
      .catch((err: ApiError) => { if (active) { setSlots([]); setSlotsError(err.message || 'Unable to load available time slots.'); } })
      .finally(() => { if (active) setSlotsLoading(false); });
    return () => { active = false; };
  }, [selectedDoctorId, selectedDate, selectedMode, isBookable, setValue]);

  const toggleReportAttachment = (reportId: string, checked: boolean) => {
    const next = checked ? [...attachedReportIds, reportId] : attachedReportIds.filter((id) => id !== reportId);
    setValue('attachedReportIds', next);
  };

  const onSubmit = async (values: BookingFormValues) => {
    setSubmitError(null);
    if (isBookable && !values.scheduledAt) {
      setSubmitError('Please select an available time slot.');
      return;
    }
    if (!isBookable && !values.preferredDate) {
      setSubmitError('Please select a preferred date.');
      return;
    }
    try {
      const appointment = await patientService.bookAppointment({
        doctorId: values.doctorId,
        hospitalId: selectedDoctor?.hospitalId ?? values.hospitalId ?? undefined,
        scheduledAt: values.scheduledAt || undefined,
        preferredDate: values.preferredDate,
        preferredTime: values.preferredTime || undefined,
        preferredTimeNote: values.preferredTimeNote || undefined,
        mode: values.mode as ConsultationMode,
        reasonForVisit: values.reasonForVisit,
        patientContactNumber: values.patientContactNumber,
        notesForDoctor: values.notesForDoctor || undefined,
        attachedReportIds: values.attachedReportIds && values.attachedReportIds.length > 0 ? values.attachedReportIds : undefined,
      });
      toast({ variant: 'success', title: 'Appointment request submitted', description: `Reference ${appointment.referenceCode || appointment.id} is pending confirmation.` });
      navigate(`/patient/appointments/confirmation/${appointment.id}`);
    } catch (err) {
      const apiErr = err as ApiError;
      setSubmitError(apiErr.message || 'Failed to submit appointment request.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={isBookable ? 'Book Appointment' : 'Request Appointment'}
        description={isBookable
          ? 'Schedule an in-person or telehealth consultation with a verified MediBridge clinician.'
          : 'Submit an appointment request. Directory-listed providers are not auto-confirmed; the hospital/provider must confirm availability.'}
        breadcrumbs={[{ label: 'Appointments', href: '/patient/appointments' }, { label: isBookable ? 'Book Appointment' : 'Request Appointment' }]}
      />

      <ServiceState
        isLoading={doctorsLoading && !routeDoctor}
        error={!routeDoctor ? doctorsError : null}
        isEmpty={!routeDoctor && doctors.length === 0}
        emptyIcon={Stethoscope}
        emptyTitle="No doctors available"
        emptyDescription="Doctors will appear here once listed."
        emptyAction={<Button variant="outline" size="sm" asChild><Link to="/patient/hospitals?tab=doctors">Browse Directory</Link></Button>}
        onRetry={() => void refetchDoctors()}
      >
        <form onSubmit={handleSubmit(onSubmit)} className="grid gap-6 lg:grid-cols-3" noValidate>
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-lg">Appointment Request Details</CardTitle>
              <CardDescription>
                {isBookable ? 'Choose a real available slot and submit your booking request.' : 'Choose a preferred date/time and submit your request. This does not confirm an appointment.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {submitError && (
                <Alert variant="destructive"><AlertCircle className="h-4 w-4" aria-hidden="true" /><AlertTitle>Could not submit request</AlertTitle><AlertDescription>{submitError}</AlertDescription></Alert>
              )}

              {!isBookable && selectedDoctor && (
                <Alert>
                  <Info className="h-4 w-4" aria-hidden="true" />
                  <AlertTitle>Request only (not a confirmed appointment)</AlertTitle>
                  <AlertDescription>
                    This doctor is listed from a public source and is not MediBridge-verified for live online booking. Your request will be saved as <strong>Pending Hospital Confirmation</strong>. Do not travel until the hospital/provider confirms.
                  </AlertDescription>
                </Alert>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="book-doctor">Doctor</Label>
                <Select value={selectedDoctorId} onValueChange={(val) => setValue('doctorId', val, { shouldValidate: true })}>
                  <SelectTrigger id="book-doctor"><SelectValue placeholder="Choose a doctor..." /></SelectTrigger>
                  <SelectContent>
                    {routeDoctor && !doctors.some(d => d.id === routeDoctor.id) && (
                      <SelectItem value={routeDoctor.id}>{routeDoctor.fullName} — {routeDoctor.specialty}{routeDoctor.hospitalName ? ` (${routeDoctor.hospitalName})` : ''}</SelectItem>
                    )}
                    {doctors.map((doc) => (
                      <SelectItem key={doc.id} value={doc.id}>{doc.fullName} — {doc.specialty}{doc.hospitalName ? ` (${doc.hospitalName})` : ''}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedDoctor && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Badge variant={isDirectoryOnly ? 'muted' : 'info'}>{isDirectoryOnly ? 'Directory listing' : 'Registered on MediBridge'}</Badge>
                    {selectedDoctor.hospitalName && <Badge variant="outline">Hospital: {selectedDoctor.hospitalName}</Badge>}
                    {isDirectoryOnly && <Badge variant="warning">Pending confirmation workflow</Badge>}
                  </div>
                )}
                {errors.doctorId && <p className="text-xs text-red-600">{errors.doctorId.message}</p>}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="patient-name">Patient name</Label>
                  <Input id="patient-name" {...register('patientName')} placeholder="Full name" />
                  {errors.patientName && <p className="text-xs text-red-600">{errors.patientName.message}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="patient-contact">Patient contact number</Label>
                  <Input id="patient-contact" {...register('patientContactNumber')} placeholder="e.g. +91 9876543210" />
                  {errors.patientContactNumber && <p className="text-xs text-red-600">{errors.patientContactNumber.message}</p>}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="book-mode">Consultation mode</Label>
                  <Select value={selectedMode} onValueChange={(val) => setValue('mode', val as ConsultationMode, { shouldValidate: true })}>
                    <SelectTrigger id="book-mode"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="IN_PERSON">In-Person Visit</SelectItem>
                      <SelectItem value="TELEHEALTH">Telehealth Video Consultation</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="book-date">Preferred date</Label>
                  <Input id="book-date" type="date" min={new Date().toISOString().split('T')[0]} {...register('preferredDate')} />
                  {errors.preferredDate && <p className="text-xs text-red-600">{errors.preferredDate.message}</p>}
                </div>
              </div>

              {isBookable ? (
                <div className="space-y-2">
                  <Label>Available time slots (real configured availability)</Label>
                  {!selectedDoctorId ? (
                    <p className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">Select a doctor above to check live slot availability.</p>
                  ) : slotsLoading ? (
                    <p className="text-xs text-muted-foreground">Loading available slots...</p>
                  ) : slotsError ? (
                    <Alert variant="warning"><AlertDescription>{slotsError}</AlertDescription></Alert>
                  ) : slots.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">No open slots returned for this date and consultation mode. Try another date.</p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {slots.map((slot) => {
                        const isoSlot = `${slot.date}T${slot.startTime}`;
                        const isSelected = selectedSlot === isoSlot;
                        return (
                          <button key={slot.slotId} type="button" disabled={!slot.available} onClick={() => { setValue('scheduledAt', isoSlot, { shouldValidate: true }); setValue('preferredTime', slot.startTime); }} className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${isSelected ? 'border-teal-600 bg-teal-600 text-white' : slot.available ? 'border-border bg-white text-navy-900 hover:border-teal-400' : 'cursor-not-allowed border-border bg-muted text-muted-foreground opacity-50'}`}>
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{slot.startTime}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {errors.scheduledAt && <p className="text-xs text-red-600">{errors.scheduledAt.message}</p>}
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="preferred-time">Preferred time (optional)</Label>
                    <Input id="preferred-time" type="time" {...register('preferredTime')} />
                    <p className="text-xs text-muted-foreground">If unknown, leave blank and add a time range note.</p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="preferred-time-note">Preferred time / time range</Label>
                    <Input id="preferred-time-note" {...register('preferredTimeNote')} placeholder="e.g. Morning 10:00-12:00" />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="book-reason">Reason for consultation</Label>
                <Textarea id="book-reason" rows={3} placeholder="Describe your primary concern or follow-up need..." {...register('reasonForVisit')} />
                {errors.reasonForVisit && <p className="text-xs text-red-600">{errors.reasonForVisit.message}</p>}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="book-notes">Additional notes (optional)</Label>
                <Textarea id="book-notes" rows={2} placeholder="Questions, recent medication changes, or context..." {...register('notesForDoctor')} />
              </div>
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Attach Shared Reports</CardTitle>
                <CardDescription>Optional: grant the booked doctor access to specific uploaded PDFs.</CardDescription>
              </CardHeader>
              <CardContent>
                {(reportsPage?.items ?? []).length > 0 ? (
                  <div className="space-y-2">
                    {(reportsPage?.items ?? []).map((rep) => (
                      <label key={rep.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border p-2.5 text-xs hover:bg-muted/40">
                        <Checkbox checked={attachedReportIds.includes(rep.id)} onCheckedChange={(c) => toggleReportAttachment(rep.id, Boolean(c))} />
                        <span className="truncate font-medium text-navy-900">{rep.fileName}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No uploaded reports available to attach yet.</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Request Summary</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Doctor</span><span className="font-medium text-navy-900">{selectedDoctor?.fullName || 'Not selected'}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Hospital</span><span className="font-medium text-navy-900">{selectedDoctor?.hospitalName || 'Not available'}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Mode</span><span className="font-medium text-navy-900">{selectedMode === 'TELEHEALTH' ? 'Telehealth' : 'In-Person'}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Preferred date</span><span className="font-medium text-navy-900">{selectedDate || 'Not selected'}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">{isBookable ? 'Selected slot' : 'Preferred time'}</span><span className="font-medium text-teal-700">{isBookable ? (selectedSlot || 'Not selected') : (watch('preferredTimeNote') || watch('preferredTime') || 'Not specified')}</span></div>
                <div className="rounded-lg border border-border bg-slate-50 p-3 text-xs text-muted-foreground">
                  {isBookable ? 'Submitting a booking request for a registered MediBridge doctor with real availability.' : 'Submitting a request only. Status will be Pending Hospital Confirmation. No appointment is confirmed automatically.'}
                </div>
                <Button type="submit" variant="secondary" className="mt-2 w-full" isLoading={isSubmitting}>
                  <Calendar className="h-4 w-4" aria-hidden="true" />
                  {isBookable ? 'Submit Booking Request' : 'Submit Appointment Request'}
                </Button>
              </CardContent>
            </Card>
          </div>
        </form>
      </ServiceState>
    </div>
  );
}