import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, CheckCircle2, FileText } from 'lucide-react';
import { doctorService } from '@/services/api/doctorService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { formatDateTime } from '@/lib/utils';

export function DoctorAppointmentsPage() {
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const { toast } = useToast();

  const { data, isLoading, error, refetch } = useApiQuery(
    () =>
      doctorService.getAppointments({
        status: statusFilter !== 'ALL' ? statusFilter : undefined,
      }),
    [statusFilter],
  );

  const appointments = data ?? [];

  const handleStatusUpdate = async (id: string, status: 'COMPLETED' | 'NO_SHOW') => {
    setBusyId(id);
    try {
      await doctorService.updateAppointmentStatus(id, status);
      toast({ variant: 'success', title: `Appointment marked as ${status.replace('_', ' ')}` });
      await refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to update appointment status' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Appointments"
        description="Manage confirmed visits, open authorized patient records, and complete consultation notes."
        actions={
          <div className="w-48">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger aria-label="Filter by status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                <SelectItem value="CONFIRMED">Confirmed</SelectItem>
                <SelectItem value="COMPLETED">Completed</SelectItem>
                <SelectItem value="CANCELLED">Cancelled</SelectItem>
                <SelectItem value="NO_SHOW">No Show</SelectItem>
              </SelectContent>
            </Select>
          </div>
        }
      />

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={appointments.length === 0}
        emptyIcon={Calendar}
        emptyTitle="No appointments match the selected filter"
        emptyDescription="Confirmed and completed patient consultations will appear here."
        onRetry={() => void refetch()}
      >
        <div className="space-y-3">
          {appointments.map((apt) => (
            <Card key={apt.id}>
              <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={apt.status} />
                    <span className="text-xs font-medium text-teal-700">
                      {formatDateTime(apt.scheduledAt)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {apt.mode === 'TELEHEALTH' ? 'Telehealth' : 'In-Person'}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-navy-900">{apt.patientName}</h3>
                  <p className="text-xs text-muted-foreground">Reason: {apt.reasonForVisit}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" asChild>
                    <Link to={`/doctor/patients/${apt.patientId}`}>Patient Details</Link>
                  </Button>
                  <Button variant="outline" size="sm" asChild>
                    <Link to={`/doctor/appointments/${apt.id}/notes`}>
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      Notes
                    </Link>
                  </Button>
                  {apt.status === 'CONFIRMED' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      isLoading={busyId === apt.id}
                      onClick={() => void handleStatusUpdate(apt.id, 'COMPLETED')}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Complete
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </ServiceState>
    </div>
  );
}
