import { useState } from 'react';
import { Calendar } from 'lucide-react';
import { hospitalAdminService } from '@/services/api/hospitalAdminService';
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

export function HospitalAppointmentManagementPage() {
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const { toast } = useToast();

  const { data, isLoading, error, refetch } = useApiQuery(
    () =>
      hospitalAdminService.getAppointments({
        status: statusFilter !== 'ALL' ? statusFilter : undefined,
      }),
    [statusFilter],
  );

  const appointments = data ?? [];

  const handleStatusChange = async (
    id: string,
    status: 'CONFIRMED' | 'CANCELLED' | 'COMPLETED',
  ) => {
    setBusyId(id);
    try {
      await hospitalAdminService.updateAppointmentStatus(id, status);
      toast({ variant: 'success', title: `Appointment updated to ${status}` });
      await refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to update appointment' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Appointment Management"
        description="Coordinate hospital-wide consultations across departments and clinicians."
        actions={
          <div className="w-48">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger aria-label="Filter appointments">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                <SelectItem value="REQUESTED">Requested</SelectItem>
                <SelectItem value="CONFIRMED">Confirmed</SelectItem>
                <SelectItem value="COMPLETED">Completed</SelectItem>
                <SelectItem value="CANCELLED">Cancelled</SelectItem>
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
        emptyTitle="No hospital appointments found"
        emptyDescription="Patient appointments booked with your hospital's clinicians will appear here."
        onRetry={() => void refetch()}
      >
        <div className="space-y-3">
          {appointments.map((apt) => (
            <Card key={apt.id}>
              <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={apt.status} />
                    <span className="text-xs font-medium text-teal-700">
                      {formatDateTime(apt.scheduledAt)}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-navy-900">
                    {apt.patientName} &middot; {apt.doctorName}
                  </p>
                  <p className="text-xs text-muted-foreground">{apt.reasonForVisit}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {apt.status === 'REQUESTED' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      isLoading={busyId === apt.id}
                      onClick={() => void handleStatusChange(apt.id, 'CONFIRMED')}
                    >
                      Confirm
                    </Button>
                  )}
                  {apt.status === 'CONFIRMED' && (
                    <Button
                      variant="outline"
                      size="sm"
                      isLoading={busyId === apt.id}
                      onClick={() => void handleStatusChange(apt.id, 'COMPLETED')}
                    >
                      Mark Completed
                    </Button>
                  )}
                  {(apt.status === 'REQUESTED' || apt.status === 'CONFIRMED') && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-red-700 hover:bg-red-50"
                      disabled={busyId === apt.id}
                      onClick={() => void handleStatusChange(apt.id, 'CANCELLED')}
                    >
                      Cancel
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
