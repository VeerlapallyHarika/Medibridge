import { Link } from 'react-router-dom';
import { Activity, Building2, ScrollText, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { platformAdminService } from '@/services/api/platformAdminService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDateTime } from '@/lib/utils';

export function AdminDashboardPage() {
  const { data, isLoading, error, refetch } = useApiQuery(
    () => platformAdminService.getDashboard(),
    [],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl bg-clinical-gradient p-6 text-white shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-200">
            Platform Governance
          </p>
          <h1 className="text-2xl font-bold text-white">MediBridge AI Control Center</h1>
          <p className="text-sm text-navy-100">
            Oversee provider credentialing, role permissions, security audit logs, and AI safety
            activity.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" size="sm" asChild>
            <Link to="/admin/doctors/verification">Doctor Verifications</Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white"
            asChild
          >
            <Link to="/admin/audit-logs">Audit Logs</Link>
          </Button>
        </div>
      </div>

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={!data}
        emptyIcon={ShieldCheck}
        emptyTitle="Platform governance data unavailable"
        emptyDescription="Authenticated Platform Admin telemetry could not be loaded."
        onRetry={() => void refetch()}
      >
        {data && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground">
                    Registered Users
                  </CardTitle>
                  <Users className="h-4 w-4 text-navy-700" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-navy-900">{data.totalUsersCount}</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground">
                    Hospital Reviews
                  </CardTitle>
                  <Building2 className="h-4 w-4 text-teal-600" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-navy-900">
                    {data.pendingHospitalVerificationsCount}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground">
                    Doctor Reviews
                  </CardTitle>
                  <ShieldCheck className="h-4 w-4 text-teal-600" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-navy-900">
                    {data.pendingDoctorVerificationsCount}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground">
                    Security Alerts
                  </CardTitle>
                  <ShieldAlert className="h-4 w-4 text-amber-600" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-navy-900">{data.securityAlertsCount}</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground">
                    AI Sessions Today
                  </CardTitle>
                  <Activity className="h-4 w-4 text-teal-600" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-navy-900">{data.aiSessionsTodayCount}</p>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-base">Recent Security Audit Events</CardTitle>
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/admin/audit-logs">View All Logs</Link>
                </Button>
              </CardHeader>
              <CardContent>
                {data.recentAuditLogs.length > 0 ? (
                  <div className="space-y-2.5">
                    {data.recentAuditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="flex flex-col gap-2 rounded-lg border border-border p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <Badge variant={log.severity === 'CRITICAL' ? 'destructive' : 'outline'}>
                              {log.severity}
                            </Badge>
                            <span className="font-semibold text-navy-900">{log.action}</span>
                            <StatusBadge status={log.outcome} />
                          </div>
                          <p className="text-muted-foreground">
                            {log.actorEmail} ({log.actorRole}) &middot; {log.resourceType}
                          </p>
                        </div>
                        <span className="text-muted-foreground">
                          {formatDateTime(log.timestamp)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={ScrollText}
                    title="No audit events recorded"
                    description="Authentication, verification, and administrative actions appear here."
                  />
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </ServiceState>
    </div>
  );
}
