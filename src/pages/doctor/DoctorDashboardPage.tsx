import { Link } from 'react-router-dom';
import { Bell, Calendar, CalendarClock, ClipboardCheck, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { doctorService } from '@/services/api/doctorService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDateTime } from '@/lib/utils';

export function DoctorDashboardPage() {
  const { user } = useAuth();
  const { data, isLoading, error, refetch } = useApiQuery(() => doctorService.getDashboard(), []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl bg-clinical-gradient p-6 text-white shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-200">
            Clinician Workspace
          </p>
          <h1 className="text-2xl font-bold text-white">
            {user?.fullName || 'Clinician Dashboard'}
          </h1>
          <p className="text-sm text-navy-100">
            Review incoming appointment requests, daily consultations, and authorized patient records.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" size="sm" asChild>
            <Link to="/doctor/requests">
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              Review Requests
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white"
            asChild
          >
            <Link to="/doctor/availability">
              <CalendarClock className="h-4 w-4" aria-hidden="true" />
              Manage Schedule
            </Link>
          </Button>
        </div>
      </div>

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={false}
        onRetry={() => void refetch()}
      >
        {data && (
          <div className="space-y-6">
            {data.profile.verificationStatus !== 'VERIFIED' && (
              <Alert variant="warning">
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                <AlertTitle>Credential Verification Status: {data.profile.verificationStatus}</AlertTitle>
                <AlertDescription>
                  Your profile becomes visible in public patient discovery once platform
                  administrators verify your medical license credentials.
                </AlertDescription>
              </Alert>
            )}

            <div className="grid gap-4 sm:grid-cols-3">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Pending Requests
                  </CardTitle>
                  <ClipboardCheck className="h-4 w-4 text-teal-600" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-navy-900">{data.pendingRequestsCount}</p>
                  <Link
                    to="/doctor/requests"
                    className="mt-1 inline-block text-xs font-medium text-teal-700 hover:underline"
                  >
                    Open request queue
                  </Link>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Today&apos;s Consultations
                  </CardTitle>
                  <Calendar className="h-4 w-4 text-navy-700" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-navy-900">
                    {data.todayAppointments.length}
                  </p>
                  <Link
                    to="/doctor/appointments"
                    className="mt-1 inline-block text-xs font-medium text-teal-700 hover:underline"
                  >
                    View full schedule
                  </Link>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Unread Alerts
                  </CardTitle>
                  <Bell className="h-4 w-4 text-teal-600" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-navy-900">
                    {data.unreadNotificationsCount}
                  </p>
                  <Link
                    to="/doctor/notifications"
                    className="mt-1 inline-block text-xs font-medium text-teal-700 hover:underline"
                  >
                    Open notifications
                  </Link>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Today&apos;s Scheduled Appointments</CardTitle>
              </CardHeader>
              <CardContent>
                {data.todayAppointments.length > 0 ? (
                  <div className="space-y-3">
                    {data.todayAppointments.map((apt) => (
                      <div
                        key={apt.id}
                        className="flex flex-col gap-3 rounded-xl border border-border p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <StatusBadge status={apt.status} />
                            <span className="text-xs font-medium text-teal-700">
                              {formatDateTime(apt.scheduledAt)}
                            </span>
                          </div>
                          <p className="mt-1 font-semibold text-navy-900">{apt.patientName}</p>
                          <p className="text-xs text-muted-foreground">{apt.reasonForVisit}</p>
                        </div>
                        <div className="flex gap-2">
                          <Button variant="outline" size="sm" asChild>
                            <Link to={`/doctor/patients/${apt.patientId}`}>Patient Record</Link>
                          </Button>
                          <Button variant="secondary" size="sm" asChild>
                            <Link to={`/doctor/appointments/${apt.id}/notes`}>
                              Consultation Note
                            </Link>
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={Calendar}
                    title="No consultations scheduled for today"
                    description="Confirmed patient appointments for today will appear here."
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
