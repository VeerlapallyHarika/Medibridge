import { Link } from 'react-router-dom';
import { Building2, Calendar, FolderKanban, Stethoscope } from 'lucide-react';
import { hospitalAdminService } from '@/services/api/hospitalAdminService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDateTime } from '@/lib/utils';

export function HospitalDashboardPage() {
  const { data, isLoading, error, refetch } = useApiQuery(
    () => hospitalAdminService.getDashboard(),
    [],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl bg-clinical-gradient p-6 text-white shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-200">
            Hospital Operations
          </p>
          <h1 className="text-2xl font-bold text-white">
            {data?.hospital.name || 'Hospital Administration'}
          </h1>
          <p className="text-sm text-navy-100">
            Manage clinical departments, affiliated physicians, and facility appointment flows.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" size="sm" asChild>
            <Link to="/hospital-admin/doctors">Manage Doctors</Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white"
            asChild
          >
            <Link to="/hospital-admin/appointments">All Appointments</Link>
          </Button>
        </div>
      </div>

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={!data}
        emptyIcon={Building2}
        emptyTitle="Hospital operations data unavailable"
        emptyDescription="Connect to your hospital administrator account to view operational metrics."
        onRetry={() => void refetch()}
      >
        {data && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Verification Status
                  </CardTitle>
                  <Building2 className="h-4 w-4 text-teal-600" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <StatusBadge status={data.hospital.verificationStatus} />
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Departments
                  </CardTitle>
                  <FolderKanban className="h-4 w-4 text-navy-700" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-navy-900">{data.departmentsCount}</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Active Doctors
                  </CardTitle>
                  <Stethoscope className="h-4 w-4 text-teal-600" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-navy-900">{data.activeDoctorsCount}</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Today / Pending Visits
                  </CardTitle>
                  <Calendar className="h-4 w-4 text-navy-700" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-navy-900">
                    {data.todayAppointmentsCount} / {data.pendingAppointmentsCount}
                  </p>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Recent Facility Appointments</CardTitle>
              </CardHeader>
              <CardContent>
                {data.recentAppointments.length > 0 ? (
                  <div className="space-y-3">
                    {data.recentAppointments.map((apt) => (
                      <div
                        key={apt.id}
                        className="flex flex-col gap-2 rounded-xl border border-border p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <StatusBadge status={apt.status} />
                            <span className="text-xs font-medium text-teal-700">
                              {formatDateTime(apt.scheduledAt)}
                            </span>
                          </div>
                          <p className="mt-1 text-sm font-semibold text-navy-900">
                            {apt.patientName} &rarr; {apt.doctorName}
                          </p>
                          <p className="text-xs text-muted-foreground">{apt.reasonForVisit}</p>
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {apt.departmentName || apt.doctorSpecialty}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={Calendar}
                    title="No recent hospital appointments"
                    description="Incoming patient appointments across your hospital departments will appear here."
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
