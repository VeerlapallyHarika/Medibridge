import { useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { hospitalAdminService } from '@/services/api/hospitalAdminService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export function HospitalDoctorAvailabilityPage() {
  const [selectedDoctorId, setSelectedDoctorId] = useState('ALL');

  const doctorsQuery = useApiQuery(() => hospitalAdminService.getDoctors(), []);
  const availabilityQuery = useApiQuery(
    () =>
      hospitalAdminService.getDoctorAvailability(
        selectedDoctorId !== 'ALL' ? selectedDoctorId : undefined,
      ),
    [selectedDoctorId],
  );

  const doctors = doctorsQuery.data ?? [];
  const rules = availabilityQuery.data ?? [];

  const getDoctorName = (doctorId: string) =>
    doctors.find((d) => d.id === doctorId)?.fullName || `Doctor ${doctorId}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Doctor Availability"
        description="Inspect active consultation schedules across your hospital's affiliated clinicians."
        actions={
          <div className="w-64">
            <Select value={selectedDoctorId} onValueChange={setSelectedDoctorId}>
              <SelectTrigger aria-label="Filter by doctor">
                <SelectValue placeholder="Filter by clinician" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Hospital Doctors</SelectItem>
                {doctors.map((doc) => (
                  <SelectItem key={doc.id} value={doc.id}>
                    {doc.fullName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        }
      />

      <ServiceState
        isLoading={availabilityQuery.isLoading}
        error={availabilityQuery.error}
        isEmpty={rules.length === 0}
        emptyIcon={CalendarClock}
        emptyTitle="No availability schedules found"
        emptyDescription="Affiliated doctors will appear here once they configure consultation hours."
        onRetry={() => void availabilityQuery.refetch()}
      >
        <div className="grid gap-3 md:grid-cols-2">
          {rules.map((rule) => (
            <Card key={rule.id}>
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-sm font-semibold text-navy-900">
                    {getDoctorName(rule.doctorId)}
                  </p>
                  <p className="text-xs font-medium text-teal-700">
                    {rule.dayOfWeek} &middot; {rule.startTime} – {rule.endTime}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {rule.slotDurationMinutes} minute slots
                  </p>
                </div>
                <Badge variant="outline">{rule.consultationMode}</Badge>
              </CardContent>
            </Card>
          ))}
        </div>
      </ServiceState>
    </div>
  );
}
