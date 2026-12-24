import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  Calendar,
  CalendarPlus,
  Clock,
  Stethoscope,
  Video,
} from 'lucide-react';
import { patientService } from '@/services/api/patientService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { Appointment } from '@/types/healthcare';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';
import { formatDate, formatDateTime } from '@/lib/utils';

export function MyAppointmentsPage() {
  const [scope, setScope] = useState<'UPCOMING' | 'PAST' | 'CANCELLED'>('UPCOMING');
  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);
  const [newDateTime, setNewDateTime] = useState('');
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const { data, isLoading, error, refetch } = useApiQuery(
    () => patientService.getAppointments({ scope }),
    [scope],
  );

  const appointments = useMemo(() => data ?? [], [data]);

  const groupedByDate = useMemo(() => {
    const groups = new Map<string, Appointment[]>();
    for (const apt of appointments) {
      const label = formatDate(apt.scheduledAt, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      const list = groups.get(label) ?? [];
      list.push(apt);
      groups.set(label, list);
    }
    return Array.from(groups.entries());
  }, [appointments]);

  const handleCancel = async () => {
    if (!cancelTarget || !cancelReason.trim()) return;
    setBusy(true);
    try {
      await patientService.cancelAppointment(cancelTarget.id, cancelReason.trim());
      toast({ variant: 'success', title: 'Appointment cancelled' });
      setCancelTarget(null);
      setCancelReason('');
      await refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to cancel appointment' });
    } finally {
      setBusy(false);
    }
  };

  const handleReschedule = async () => {
    if (!rescheduleTarget || !newDateTime) return;
    setBusy(true);
    try {
      await patientService.rescheduleAppointment(rescheduleTarget.id, newDateTime);
      toast({ variant: 'success', title: 'Appointment rescheduled' });
      setRescheduleTarget(null);
      setNewDateTime('');
      await refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to reschedule appointment' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', href: '/patient/dashboard' },
          { label: 'My Appointments' },
        ]}
        title="My Appointments"
        description="Manage upcoming visits, review past consultations, or reschedule bookings."
        actions={
          <Button variant="secondary" size="sm" asChild>
            <Link to="/patient/appointments/book">
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              Book Appointment
            </Link>
          </Button>
        }
      />

      <Tabs value={scope} onValueChange={(v) => setScope(v as typeof scope)}>
        <TabsList className="rounded-xl bg-slate-100 p-1">
          <TabsTrigger
            value="UPCOMING"
            className="rounded-lg data-[state=active]:bg-white data-[state=active]:text-teal-800 data-[state=active]:shadow-soft"
          >
            Upcoming
          </TabsTrigger>
          <TabsTrigger
            value="PAST"
            className="rounded-lg data-[state=active]:bg-white data-[state=active]:text-teal-800 data-[state=active]:shadow-soft"
          >
            Past
          </TabsTrigger>
          <TabsTrigger
            value="CANCELLED"
            className="rounded-lg data-[state=active]:bg-white data-[state=active]:text-teal-800 data-[state=active]:shadow-soft"
          >
            Cancelled / Declined
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={appointments.length === 0}
        emptyIcon={Calendar}
        emptyTitle={`No ${scope.toLowerCase()} appointments`}
        emptyDescription="Your scheduled consultations will appear here once booked."
        emptyAction={
          scope === 'UPCOMING' ? (
            <Button variant="secondary" size="sm" asChild>
              <Link to="/patient/appointments/book">Book / Request Appointment</Link>
            </Button>
          ) : undefined
        }
        onRetry={() => void refetch()}
      >
        <div className="space-y-6">
          {groupedByDate.map(([dateLabel, items]) => (
            <section key={dateLabel} className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Calendar className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                <span>{dateLabel}</span>
              </div>

              <div className="space-y-3">
                {items.map((apt) => {
                  const canModify =
                    apt.status === 'REQUESTED' ||
                    apt.status === 'PENDING_HOSPITAL_CONFIRMATION' ||
                    apt.status === 'CONFIRMED';

                  return (
                    <Card
                      key={apt.id}
                      className="rounded-2xl border-border/80 transition-all hover:border-teal-300/80 hover:shadow-soft"
                    >
                      <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3.5">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-200/70">
                            {apt.mode === 'TELEHEALTH' ? (
                              <Video className="h-5 w-5" aria-hidden="true" />
                            ) : (
                              <Stethoscope className="h-5 w-5" aria-hidden="true" />
                            )}
                          </div>
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusBadge status={apt.status} />
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-navy-700">
                                {apt.mode === 'TELEHEALTH' ? 'Telehealth Video' : 'In-Person Visit'}
                              </span>
                            </div>
                            <h3 className="text-base font-semibold text-navy-900">
                              {apt.doctorName}
                            </h3>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                              <span>{apt.doctorSpecialty}</span>
                              {apt.hospitalName && (
                                <span className="inline-flex items-center gap-1">
                                  <Building2 className="h-3 w-3" aria-hidden="true" />
                                  {apt.hospitalName}
                                </span>
                              )}
                            </div>
                            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700">
                              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                              {formatDateTime(apt.scheduledAt)}
                            </p>
                            {apt.reasonForVisit && (
                              <p className="text-xs text-muted-foreground">
                                Reason: {apt.reasonForVisit}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          <Button variant="outline" size="sm" asChild>
                            <Link to={`/patient/appointments/confirmation/${apt.id}`}>Details</Link>
                          </Button>
                          {canModify && (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setRescheduleTarget(apt);
                                  setNewDateTime(apt.scheduledAt.slice(0, 16));
                                }}
                              >
                                Reschedule
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-red-700 hover:bg-red-50 hover:text-red-800"
                                onClick={() => setCancelTarget(apt)}
                              >
                                Cancel
                              </Button>
                            </>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </ServiceState>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onOpenChange={(o) => !o && setCancelTarget(null)}
        title="Cancel appointment?"
        description={`Please provide a brief reason for cancelling your appointment with ${cancelTarget?.doctorName ?? ''}.`}
        confirmLabel="Confirm Cancellation"
        variant="destructive"
        isLoading={busy}
        onConfirm={() => void handleCancel()}
      >
        <div className="space-y-1.5">
          <Label htmlFor="cancel-reason">Cancellation Reason</Label>
          <Textarea
            id="cancel-reason"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Schedule conflict, symptom resolved, etc."
          />
        </div>
      </ConfirmDialog>

      <Dialog open={Boolean(rescheduleTarget)} onOpenChange={(o) => !o && setRescheduleTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reschedule Appointment</DialogTitle>
            <DialogDescription>
              Choose a new date and time for your consultation with {rescheduleTarget?.doctorName}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="reschedule-dt">New Date &amp; Time</Label>
            <Input
              id="reschedule-dt"
              type="datetime-local"
              value={newDateTime}
              onChange={(e) => setNewDateTime(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRescheduleTarget(null)} disabled={busy}>
              Close
            </Button>
            <Button
              variant="secondary"
              isLoading={busy}
              disabled={!newDateTime}
              onClick={() => void handleReschedule()}
            >
              Save New Time
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
