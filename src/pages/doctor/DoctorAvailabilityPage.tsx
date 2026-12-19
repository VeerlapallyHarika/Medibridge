import { useState } from 'react';
import { CalendarClock, Plus, Trash2 } from 'lucide-react';
import { doctorService } from '@/services/api/doctorService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { ConsultationMode, DoctorAvailabilityRule } from '@/types/healthcare';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { Badge } from '@/components/ui/badge';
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
import { useToast } from '@/components/ui/toast';
import { formatDate } from '@/lib/utils';

const DAYS: DoctorAvailabilityRule['dayOfWeek'][] = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
];

export function DoctorAvailabilityPage() {
  const { toast } = useToast();
  const [dayOfWeek, setDayOfWeek] = useState<DoctorAvailabilityRule['dayOfWeek']>('MONDAY');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:00');
  const [slotDuration, setSlotDuration] = useState('30');
  const [mode, setMode] = useState<ConsultationMode | 'BOTH'>('BOTH');
  const [savingRule, setSavingRule] = useState(false);

  const [exceptionDate, setExceptionDate] = useState('');
  const [exceptionReason, setExceptionReason] = useState('');
  const [savingException, setSavingException] = useState(false);

  const rulesQuery = useApiQuery(() => doctorService.getAvailabilityRules(), []);
  const exceptionsQuery = useApiQuery(() => doctorService.getAvailabilityExceptions(), []);

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (startTime >= endTime) {
      toast({ variant: 'error', title: 'End time must be after start time' });
      return;
    }
    setSavingRule(true);
    try {
      await doctorService.saveAvailabilityRule({
        dayOfWeek,
        startTime,
        endTime,
        slotDurationMinutes: Number(slotDuration),
        consultationMode: mode,
        active: true,
      });
      toast({ variant: 'success', title: 'Weekly availability rule added' });
      await rulesQuery.refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to save availability rule' });
    } finally {
      setSavingRule(false);
    }
  };

  const handleDeleteRule = async (id: string) => {
    try {
      await doctorService.deleteAvailabilityRule(id);
      toast({ variant: 'success', title: 'Schedule rule removed' });
      await rulesQuery.refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to remove schedule rule' });
    }
  };

  const handleAddException = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exceptionDate) return;
    setSavingException(true);
    try {
      await doctorService.createAvailabilityException({
        date: exceptionDate,
        available: false,
        reason: exceptionReason.trim() || 'Blocked date',
      });
      toast({ variant: 'success', title: 'Blocked date added' });
      setExceptionDate('');
      setExceptionReason('');
      await exceptionsQuery.refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to add date exception' });
    } finally {
      setSavingException(false);
    }
  };

  const handleDeleteException = async (id: string) => {
    try {
      await doctorService.deleteAvailabilityException(id);
      toast({ variant: 'success', title: 'Date exception removed' });
      await exceptionsQuery.refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to remove exception' });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Availability Management"
        description="Configure weekly recurring consultation hours and date-specific blocked days."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Add Weekly Consultation Block</CardTitle>
            <CardDescription>
              Patients can only book open slots within your active rules.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAddRule} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Day of Week</Label>
                  <Select
                    value={dayOfWeek}
                    onValueChange={(v) => setDayOfWeek(v as DoctorAvailabilityRule['dayOfWeek'])}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DAYS.map((d) => (
                        <SelectItem key={d} value={d}>
                          {d.charAt(0) + d.slice(1).toLowerCase()}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Consultation Mode</Label>
                  <Select
                    value={mode}
                    onValueChange={(v) => setMode(v as ConsultationMode | 'BOTH')}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="BOTH">In-Person &amp; Telehealth</SelectItem>
                      <SelectItem value="IN_PERSON">In-Person Only</SelectItem>
                      <SelectItem value="TELEHEALTH">Telehealth Only</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="av-start">Start Time</Label>
                  <Input
                    id="av-start"
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="av-end">End Time</Label>
                  <Input
                    id="av-end"
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Slot Length</Label>
                  <Select value={slotDuration} onValueChange={setSlotDuration}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="15">15 min</SelectItem>
                      <SelectItem value="20">20 min</SelectItem>
                      <SelectItem value="30">30 min</SelectItem>
                      <SelectItem value="45">45 min</SelectItem>
                      <SelectItem value="60">60 min</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <Button type="submit" variant="secondary" isLoading={savingRule}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Availability Rule
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Block Specific Date (Leave / Holiday)</CardTitle>
            <CardDescription>Prevent new bookings on specific dates.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAddException} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="ex-date">Date</Label>
                <Input
                  id="ex-date"
                  type="date"
                  min={new Date().toISOString().split('T')[0]}
                  value={exceptionDate}
                  onChange={(e) => setExceptionDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ex-reason">Reason (Internal note)</Label>
                <Input
                  id="ex-reason"
                  placeholder="Conference, clinic closure, personal leave"
                  value={exceptionReason}
                  onChange={(e) => setExceptionReason(e.target.value)}
                />
              </div>
              <Button
                type="submit"
                variant="outline"
                isLoading={savingException}
                disabled={!exceptionDate}
              >
                Block Date
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Active Weekly Rules</CardTitle>
          </CardHeader>
          <CardContent>
            <ServiceState
              isLoading={rulesQuery.isLoading}
              error={rulesQuery.error}
              isEmpty={(rulesQuery.data ?? []).length === 0}
              emptyIcon={CalendarClock}
              emptyTitle="No weekly schedule rules defined"
              emptyDescription="Add your consultation hours above so patients can view available slots."
              onRetry={() => void rulesQuery.refetch()}
            >
              <div className="space-y-2.5">
                {(rulesQuery.data ?? []).map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-navy-900">
                          {rule.dayOfWeek}
                        </span>
                        <Badge variant="outline">{rule.consultationMode}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {rule.startTime} – {rule.endTime} &middot; {rule.slotDurationMinutes} min slots
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Delete rule"
                      onClick={() => void handleDeleteRule(rule.id)}
                    >
                      <Trash2 className="h-4 w-4 text-red-600" />
                    </Button>
                  </div>
                ))}
              </div>
            </ServiceState>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Blocked Dates &amp; Exceptions</CardTitle>
          </CardHeader>
          <CardContent>
            <ServiceState
              isLoading={exceptionsQuery.isLoading}
              error={exceptionsQuery.error}
              isEmpty={(exceptionsQuery.data ?? []).length === 0}
              emptyIcon={CalendarClock}
              emptyTitle="No blocked dates"
              emptyDescription="Date overrides and leave blocks will appear here."
              onRetry={() => void exceptionsQuery.refetch()}
            >
              <div className="space-y-2.5">
                {(exceptionsQuery.data ?? []).map((ex) => (
                  <div
                    key={ex.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-navy-900">{formatDate(ex.date)}</p>
                      <p className="text-xs text-muted-foreground">{ex.reason || 'Unavailable'}</p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Remove exception"
                      onClick={() => void handleDeleteException(ex.id)}
                    >
                      <Trash2 className="h-4 w-4 text-red-600" />
                    </Button>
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
