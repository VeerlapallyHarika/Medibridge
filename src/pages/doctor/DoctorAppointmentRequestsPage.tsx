import { useState } from 'react';
import { Check, ClipboardCheck, X } from 'lucide-react';
import { doctorService } from '@/services/api/doctorService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { Appointment } from '@/types/healthcare';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';
import { formatDateTime } from '@/lib/utils';

export function DoctorAppointmentRequestsPage() {
  const [declineTarget, setDeclineTarget] = useState<Appointment | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const { toast } = useToast();

  const { data, isLoading, error, refetch } = useApiQuery(
    () => doctorService.getAppointmentRequests(),
    [],
  );

  const requests = data ?? [];

  const handleApprove = async (apt: Appointment) => {
    setBusyId(apt.id);
    try {
      await doctorService.respondToAppointmentRequest(apt.id, 'APPROVE');
      toast({ variant: 'success', title: `Confirmed appointment with ${apt.patientName}` });
      await refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to approve appointment request' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDecline = async () => {
    if (!declineTarget) return;
    setBusyId(declineTarget.id);
    try {
      await doctorService.respondToAppointmentRequest(
        declineTarget.id,
        'DECLINE',
        declineReason.trim() || 'Clinician unavailable at requested time',
      );
      toast({ variant: 'info', title: 'Appointment request declined' });
      setDeclineTarget(null);
      setDeclineReason('');
      await refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to decline request' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Appointment Requests"
        description="Review incoming patient booking requests and confirm or decline consultation slots."
      />

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={requests.length === 0}
        emptyIcon={ClipboardCheck}
        emptyTitle="No pending appointment requests"
        emptyDescription="New patient appointment requests awaiting your confirmation will appear here."
        onRetry={() => void refetch()}
      >
        <div className="space-y-3">
          {requests.map((req) => (
            <Card key={req.id}>
              <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={req.status} />
                    <span className="text-xs font-medium text-teal-700">
                      {formatDateTime(req.scheduledAt)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      ({req.mode === 'TELEHEALTH' ? 'Telehealth' : 'In-Person'})
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-navy-900">{req.patientName}</h3>
                  <p className="text-sm text-muted-foreground">Reason: {req.reasonForVisit}</p>
                  {req.notesForDoctor && (
                    <p className="text-xs text-navy-700">Patient note: {req.notesForDoctor}</p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    isLoading={busyId === req.id}
                    onClick={() => void handleApprove(req)}
                  >
                    <Check className="h-4 w-4" aria-hidden="true" />
                    Approve
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busyId === req.id}
                    onClick={() => setDeclineTarget(req)}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    Decline
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </ServiceState>

      <ConfirmDialog
        open={Boolean(declineTarget)}
        onOpenChange={(o) => !o && setDeclineTarget(null)}
        title="Decline appointment request?"
        description={`Provide an explanation for ${declineTarget?.patientName ?? 'the patient'}.`}
        confirmLabel="Decline Request"
        variant="destructive"
        isLoading={Boolean(busyId)}
        onConfirm={() => void handleDecline()}
      >
        <div className="space-y-1.5">
          <Label htmlFor="decline-reason">Reason</Label>
          <Textarea
            id="decline-reason"
            value={declineReason}
            onChange={(e) => setDeclineReason(e.target.value)}
            placeholder="Suggested alternative time or referral guidance..."
          />
        </div>
      </ConfirmDialog>
    </div>
  );
}
