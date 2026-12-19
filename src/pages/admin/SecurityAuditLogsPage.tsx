import { useState } from 'react';
import { ScrollText, Search } from 'lucide-react';
import { platformAdminService } from '@/services/api/platformAdminService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatDateTime } from '@/lib/utils';

export function SecurityAuditLogsPage() {
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [severity, setSeverity] = useState('ALL');
  const [outcome, setOutcome] = useState('ALL');
  const [page, setPage] = useState(1);

  const { data, isLoading, error, refetch } = useApiQuery(
    () =>
      platformAdminService.getSecurityAuditLogs({
        query: appliedQuery || undefined,
        severity: severity !== 'ALL' ? severity : undefined,
        outcome: outcome !== 'ALL' ? outcome : undefined,
        page,
        pageSize: 25,
      }),
    [appliedQuery, severity, outcome, page],
  );

  const logs = data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Security Audit Logs"
        description="Inspect authentication events, clinical record access, and administrative policy changes."
      />

      <Card>
        <CardContent className="p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setAppliedQuery(query);
            }}
            className="flex flex-wrap gap-3"
          >
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search actor email, action, or resource..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <div className="w-40">
              <Select value={severity} onValueChange={setSeverity}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Severities</SelectItem>
                  <SelectItem value="INFO">Info</SelectItem>
                  <SelectItem value="WARNING">Warning</SelectItem>
                  <SelectItem value="CRITICAL">Critical</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="w-40">
              <Select value={outcome} onValueChange={setOutcome}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Outcomes</SelectItem>
                  <SelectItem value="SUCCESS">Success</SelectItem>
                  <SelectItem value="FAILURE">Failure</SelectItem>
                  <SelectItem value="DENIED">Denied</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button type="submit" variant="outline">
              Filter
            </Button>
          </form>
        </CardContent>
      </Card>

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={logs.length === 0}
        emptyIcon={ScrollText}
        emptyTitle="No security audit logs found"
        emptyDescription="Audit trail records matching your filters will appear here."
        onRetry={() => void refetch()}
      >
        <div className="overflow-x-auto rounded-xl border border-border bg-white shadow-soft">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/50 font-semibold uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Resource</th>
                <th className="px-4 py-3">Severity</th>
                <th className="px-4 py-3">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {logs.map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                    {formatDateTime(log.timestamp)}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-navy-900">{log.actorEmail}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {log.actorRole} {log.ipAddress ? `· ${log.ipAddress}` : ''}
                    </p>
                  </td>
                  <td className="px-4 py-3 font-medium text-navy-900">{log.action}</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {log.resourceType}
                    {log.resourceId ? ` (${log.resourceId})` : ''}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={log.severity === 'CRITICAL' ? 'destructive' : 'outline'}>
                      {log.severity}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={log.outcome} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {data && data.totalPages > 1 && (
          <div className="flex items-center justify-between pt-3">
            <p className="text-xs text-muted-foreground">
              Page {data.page} of {data.totalPages}
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </ServiceState>
    </div>
  );
}
