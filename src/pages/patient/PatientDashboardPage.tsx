import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Bell,
  Calendar,
  CalendarPlus,
  FileSearch,
  FolderHeart,
  HeartPulse,
  Stethoscope,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { patientService } from '@/services/api/patientService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';
import { MedicalDisclaimerBanner } from '@/components/common/MedicalDisclaimerBanner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { formatDate, formatDateTime } from '@/lib/utils';

export function PatientDashboardPage() {
  const { user } = useAuth();
  const { data, isLoading, error, refetch } = useApiQuery(() => patientService.getDashboard(), []);

  const firstName = user?.fullName?.split(' ')[0] || 'Patient';

  return (
    <div className="space-y-6">
      {/* Personalized Greeting */}
      <div className="flex flex-col gap-4 rounded-2xl bg-clinical-gradient p-6 text-white shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-200">
            Patient Health Workspace
          </p>
          <h1 className="text-2xl font-bold text-white">Welcome back, {firstName}</h1>
          <p className="text-sm text-navy-100">
            Navigate your symptoms, review lab reports, and coordinate upcoming care in one place.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" size="sm" asChild>
            <Link to="/patient/symptom-assistant">
              <Activity className="h-4 w-4" aria-hidden="true" />
              Symptom Assistant
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white"
            asChild
          >
            <Link to="/patient/appointments/book">
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              Book Appointment
            </Link>
          </Button>
        </div>
      </div>

      {/* Quick Action Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            title: 'AI Symptom Assistant',
            desc: 'Guided symptom navigation & red-flag check',
            to: '/patient/symptom-assistant',
            icon: Activity,
          },
          {
            title: 'Analyze Lab PDF',
            desc: 'Extract metrics & plain-language notes',
            to: '/patient/report-analyzer',
            icon: FileSearch,
          },
          {
            title: 'Find Doctors',
            desc: 'Search verified specialists & slots',
            to: '/patient/doctors',
            icon: Stethoscope,
          },
          {
            title: 'Health Profile',
            desc: 'Manage allergies, meds & conditions',
            to: '/patient/health-profile',
            icon: HeartPulse,
          },
        ].map((action) => {
          const Icon = action.icon;
          return (
            <Link key={action.to} to={action.to} className="group">
              <Card className="h-full transition-all group-hover:border-teal-300 group-hover:shadow-card">
                <CardContent className="flex items-start gap-3.5 p-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700 group-hover:bg-teal-600 group-hover:text-white transition-colors">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-navy-900">{action.title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{action.desc}</p>
                  </div>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={false}
        onRetry={() => void refetch()}
        loadingRows={3}
      >
        {data && (
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Upcoming Appointment */}
            <Card className="lg:col-span-2">
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-base">Upcoming Appointment</CardTitle>
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/patient/appointments">
                    All Appointments
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent>
                {data.upcomingAppointment ? (
                  <div className="flex flex-col gap-4 rounded-xl border border-border bg-muted/20 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={data.upcomingAppointment.status} />
                        <span className="text-xs font-medium text-muted-foreground">
                          {data.upcomingAppointment.mode === 'TELEHEALTH'
                            ? 'Telehealth Video'
                            : 'In-Person Visit'}
                        </span>
                      </div>
                      <p className="text-base font-semibold text-navy-900">
                        {data.upcomingAppointment.doctorName}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {data.upcomingAppointment.doctorSpecialty}
                        {data.upcomingAppointment.hospitalName
                          ? ` · ${data.upcomingAppointment.hospitalName}`
                          : ''}
                      </p>
                      <p className="text-sm font-medium text-teal-700">
                        {formatDateTime(data.upcomingAppointment.scheduledAt)}
                      </p>
                    </div>
                    <Button variant="outline" size="sm" asChild>
                      <Link to={`/patient/appointments/confirmation/${data.upcomingAppointment.id}`}>
                        View Details
                      </Link>
                    </Button>
                  </div>
                ) : (
                  <EmptyState
                    icon={Calendar}
                    title="No upcoming appointments scheduled"
                    description="Book an in-person or telehealth consultation with a verified clinician."
                    action={
                      <Button variant="secondary" size="sm" asChild>
                        <Link to="/patient/appointments/book">Book Appointment</Link>
                      </Button>
                    }
                  />
                )}
              </CardContent>
            </Card>

            {/* Health Profile Completion & Notifications */}
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Health Profile Completion</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Profile readiness</span>
                    <span className="font-semibold text-navy-900">
                      {data.profileCompletionPercentage}%
                    </span>
                  </div>
                  <Progress value={data.profileCompletionPercentage} />
                  <p className="text-xs text-muted-foreground">
                    Keeping allergies, medications, and emergency contacts updated improves AI
                    context and consultation prep.
                  </p>
                  <Button variant="outline" size="sm" className="w-full" asChild>
                    <Link to="/patient/health-profile">Update Health Profile</Link>
                  </Button>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-base">Notifications</CardTitle>
                  <Bell className="h-4 w-4 text-teal-600" aria-hidden="true" />
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {data.unreadNotificationsCount > 0
                      ? `You have ${data.unreadNotificationsCount} unread notification(s).`
                      : 'You are all caught up with no unread alerts.'}
                  </p>
                  <Button variant="outline" size="sm" className="w-full" asChild>
                    <Link to="/patient/notifications">Open Notification Center</Link>
                  </Button>
                </CardContent>
              </Card>
            </div>

            {/* Recent Medical Reports */}
            <Card className="lg:col-span-2">
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-base">Recent Medical Reports</CardTitle>
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/patient/reports">View All</Link>
                </Button>
              </CardHeader>
              <CardContent>
                {data.recentReports.length > 0 ? (
                  <div className="space-y-2.5">
                    {data.recentReports.map((report) => (
                      <div
                        key={report.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-navy-900">
                            {report.fileName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Uploaded {formatDate(report.uploadedAt)}
                            {report.reportType ? ` · ${report.reportType}` : ''}
                          </p>
                        </div>
                        <StatusBadge status={report.analysisStatus} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={FolderHeart}
                    title="No medical reports uploaded yet"
                    description="Upload a lab or diagnostic PDF to extract structured values and explanations."
                    action={
                      <Button variant="outline" size="sm" asChild>
                        <Link to="/patient/report-analyzer">Analyze a Report</Link>
                      </Button>
                    }
                  />
                )}
              </CardContent>
            </Card>

            {/* Recent AI Assessments */}
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-base">Recent AI Assessments</CardTitle>
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/patient/symptom-assistant">New</Link>
                </Button>
              </CardHeader>
              <CardContent>
                {data.recentAssessments.length > 0 ? (
                  <div className="space-y-2.5">
                    {data.recentAssessments.map((session) => (
                      <Link
                        key={session.sessionId}
                        to={`/patient/symptom-assistant?session=${session.sessionId}`}
                        className="block rounded-lg border border-border p-3 hover:bg-muted/40"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <StatusBadge status={session.urgencyLevel} />
                          <span className="text-[11px] text-muted-foreground">
                            {formatDate(session.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1.5 line-clamp-2 text-xs font-medium text-navy-900">
                          {session.primarySymptoms}
                        </p>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={Activity}
                    title="No symptom assessments yet"
                    description="Start a guided check to review explainable next steps."
                  />
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </ServiceState>

      <MedicalDisclaimerBanner compact />
    </div>
  );
}
