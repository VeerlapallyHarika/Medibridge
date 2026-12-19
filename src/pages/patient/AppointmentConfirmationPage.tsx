import { Link, useParams } from 'react-router-dom';
import { CalendarCheck2, Printer } from 'lucide-react';
import { patientService } from '@/services/api/patientService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDateTime } from '@/lib/utils';

export function AppointmentConfirmationPage() {
  const { appointmentId = '' } = useParams();

  const {
    data: appointment,
    isLoading,
    error,
    refetch,
  } = useApiQuery(() => patientService.getAppointmentById(appointmentId), [appointmentId]);

  const isPending = appointment?.status === 'PENDING_HOSPITAL_CONFIRMATION' || appointment?.status === 'REQUESTED';

  return (
    <div className="space-y-6">
      <PageHeader
        title={isPending ? 'Appointment Request Submitted' : 'Appointment Details'}
        breadcrumbs={[
          { label: 'My Appointments', href: '/patient/appointments' },
          { label: isPending ? 'Request Submitted' : 'Details' },
        ]}
        actions={
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print Summary
          </Button>
        }
      />

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={!appointment}
        emptyIcon={CalendarCheck2}
        emptyTitle="Appointment details not found"
        emptyDescription="We could not locate this appointment confirmation."
        onRetry={() => void refetch()}
      >
        {appointment && (
          <Card className="mx-auto max-w-2xl shadow-card">
            <CardHeader className="border-b border-border bg-teal-50/40">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-teal-600 text-white">
                    <CalendarCheck2 className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <CardTitle>Request Reference {appointment.referenceCode || appointment.id}</CardTitle>
                    <p className="text-xs text-muted-foreground">
                      Submitted {formatDateTime(appointment.createdAt)}
                    </p>
                  </div>
                </div>
                <StatusBadge status={appointment.status} />
              </div>
            </CardHeader>
            <CardContent className="space-y-4 p-6 text-sm">
              {isPending && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <p className="font-semibold">Pending hospital/provider confirmation</p>
                  <p className="mt-1 text-xs">This is an appointment request, not a confirmed appointment. The hospital/provider must confirm availability before the visit is scheduled.</p>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-muted-foreground">Clinician</p>
                  <p className="font-semibold text-navy-900">{appointment.doctorName}</p>
                  {appointment.doctorSpecialty && (
                    <p className="text-xs text-teal-700">{appointment.doctorSpecialty}</p>
                  )}
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Facility</p>
                  <p className="font-semibold text-navy-900">
                    {appointment.hospitalName || 'Independent / Telehealth Practice'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Preferred / Scheduled Date &amp; Time</p>
                  <p className="font-semibold text-navy-900">
                    {formatDateTime(appointment.scheduledAt)}
                  </p>
                  {appointment.preferredTimeNote && <p className="text-xs text-muted-foreground">Preferred time note: {appointment.preferredTimeNote}</p>}
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Consultation Mode</p>
                  <p className="font-semibold text-navy-900">
                    {appointment.mode === 'TELEHEALTH' ? 'Telehealth Video' : 'In-Person Visit'}
                  </p>
                </div>
                {appointment.patientContactNumber && (
                  <div>
                    <p className="text-xs text-muted-foreground">Contact Number</p>
                    <p className="font-semibold text-navy-900">{appointment.patientContactNumber}</p>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-border bg-muted/20 p-3.5">
                <p className="text-xs font-semibold text-muted-foreground">Reason for Consultation</p>
                <p className="mt-1 text-navy-900">{appointment.reasonForVisit}</p>
              </div>

              {appointment.notesForDoctor && (
                <div className="rounded-lg border border-border bg-muted/20 p-3.5">
                  <p className="text-xs font-semibold text-muted-foreground">Additional Notes</p>
                  <p className="mt-1 text-navy-900">{appointment.notesForDoctor}</p>
                </div>
              )}

              {appointment.cancellationReason && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3.5">
                  <p className="text-xs font-semibold text-red-700">Cancellation / Rejection Reason</p>
                  <p className="mt-1 text-red-900">{appointment.cancellationReason}</p>
                </div>
              )}

              <div className="flex flex-wrap gap-3 pt-2">
                <Button variant="secondary" asChild>
                  <Link to="/patient/appointments">View My Appointments</Link>
                </Button>
                <Button variant="outline" asChild>
                  <Link to="/patient/dashboard">Return to Dashboard</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </ServiceState>
    </div>
  );
}
