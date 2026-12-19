import { useState } from 'react';
import { Activity } from 'lucide-react';
import { platformAdminService } from '@/services/api/platformAdminService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatDateTime } from '@/lib/utils';

export function AiActivityMonitoringPage() {
  const [featureType, setFeatureType] = useState('ALL');
  const [emergencyOnly, setEmergencyOnly] = useState(false);
  const [unclearOnly, setUnclearOnly] = useState(false);

  const { data, isLoading, error, refetch } = useApiQuery(
    () =>
      platformAdminService.getAiActivityLogs({
        featureType: featureType !== 'ALL' ? featureType : undefined,
        emergencyOnly: emergencyOnly || undefined,
        unclearOnly: unclearOnly || undefined,
        pageSize: 30,
      }),
    [featureType, emergencyOnly, unclearOnly],
  );

  const logs = data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Activity Monitoring"
        description="Monitor AI Symptom Assistant and Report Analyzer safety telemetry, emergency flags, and disclaimer compliance."
      />

      <Card>
        <CardContent className="flex flex-wrap items-center gap-5 p-4">
          <div className="w-56">
            <Select value={featureType} onValueChange={setFeatureType}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All AI Features</SelectItem>
                <SelectItem value="SYMPTOM_ASSISTANT">AI Symptom Assistant</SelectItem>
                <SelectItem value="REPORT_ANALYZER">Medical Report Analyzer</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-navy-900">
            <Checkbox
              checked={emergencyOnly}
              onCheckedChange={(c) => setEmergencyOnly(Boolean(c))}
            />
            <span>Emergency Flagged Only</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-navy-900">
            <Checkbox checked={unclearOnly} onCheckedChange={(c) => setUnclearOnly(Boolean(c))} />
            <span>Unclear-Data Flagged Only</span>
          </label>
        </CardContent>
      </Card>

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={logs.length === 0}
        emptyIcon={Activity}
        emptyTitle="No AI activity logs recorded"
        emptyDescription="AI safety and performance telemetry appears here as patients use the Symptom Assistant or Report Analyzer."
        onRetry={() => void refetch()}
      >
        <div className="overflow-x-auto rounded-xl border border-border bg-white shadow-soft">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/50 font-semibold uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Feature</th>
                <th className="px-4 py-3">Session ID</th>
                <th className="px-4 py-3">Urgency / Status</th>
                <th className="px-4 py-3">Safety Flags</th>
                <th className="px-4 py-3">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {logs.map((entry) => (
                <tr key={entry.id}>
                  <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                    {formatDateTime(entry.timestamp)}
                  </td>
                  <td className="px-4 py-3 font-medium text-navy-900">
                    {entry.featureType.replace(/_/g, ' ')}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-muted-foreground">
                    {entry.sessionId}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={entry.urgencyOrStatus} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {entry.emergencyFlagged && (
                        <Badge variant="destructive">Emergency Alert</Badge>
                      )}
                      {entry.unclearDataFlagged && (
                        <Badge variant="warning">Unclear Data</Badge>
                      )}
                      {entry.disclaimerDisplayed && (
                        <Badge variant="success">Disclaimer Shown</Badge>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {entry.latencyMs ? `${entry.latencyMs} ms` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ServiceState>
    </div>
  );
}
