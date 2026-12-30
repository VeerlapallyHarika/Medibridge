import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  Bot,
  Calendar,
  CalendarPlus,
  FileSearch,
  FolderHeart,
  HeartPulse,
  ShieldCheck,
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

const QUICK_ACTIONS = [
  {
    title: 'Health Assistant',
    desc: 'Symptoms, lab reports & health Q&A',
    to: '/patient/assistant',
    icon: Bot,
    accent: 'bg-teal-600 text-white',
  },
  {
    title: 'My Reports',
    desc: 'Upload PDFs & inspect lab values',
    to: '/patient/reports',
    icon: FileSearch,
    accent: 'bg-teal-50 text-teal-700 group-hover:bg-teal-600 group-hover:text-white',
  },
  {
    title: 'Find Hospitals & Doctors',
    desc: 'Search verified specialists & clinics',
    to: '/patient/hospitals',
    icon: Stethoscope,
    accent: 'bg-teal-50 text-teal-700 group-hover:bg-teal-600 group-hover:text-white',
  },
  {
    title: 'Health Profile',
    desc: 'Allergies, meds & emergency contacts',
    to: '/patient/health-profile',
    icon: HeartPulse,
    accent: 'bg-teal-50 text-teal-700 group-hover:bg-teal-600 group-hover:text-white',
  },
] as const;

export function PatientDashboardPage() {
  const { user } = useAuth();
  const { data, isLoading, error, refetch } = useApiQuery(() => patientService.getDashboard(), []);

  const firstName = user?.fullName?.split(' ')[0] || 'Patient';

  return (
    <div className="space-y-6">
      {/* Personalized Welcome Banner */}
      <div className="flex flex-col gap-4 rounded-2xl bg-clinical-gradient p-6 text-white shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-teal-200">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Patient Health Workspace
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-white">Welcome back, {firstName}</h1>
          <p className="max-w-xl text-sm text-navy-100">
            Access the AI Health Assistant, review your lab reports, and coordinate upcoming care in one place.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" size="sm" asChild>
            <Link to="/patient/assistant">
              <Bot className="h-4 w-4" aria-hidden="true" />
              Open Health Assistant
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

      {/* Quick Actions */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {QUICK_ACTIONS.map((action) => {
          const Icon = action.icon;
          return (
            <Link key={action.to} to={action.to} className="group focus:outline-none">
              <Card className="h-full rounded-2xl border-border/80 transition-all hover:border-teal-300 hover:shadow-card group-focus-visible:ring-2 group-focus-visible:ring-teal-500">
                <CardContent className="flex items-start gap-3.5 p-4">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${action.accent}`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-navy-900">{action.title}</p>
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
          <>
            {/* Real API Metrics Summary Strip */}
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="rounded-2xl border-border/80">
                <CardContent className="p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Upcoming Visit
                  </p>
                  <p className="mt-1.5 text-lg font-bold text-navy-900">
                    {data.upcomingAppointment ? 'Scheduled' : 'None'}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {data.upcomingAppointment
                      ? formatDate(data.upcomingAppointment.scheduledAt)
                      : 'No active booking'}
                  </p>
                </CardContent>
              </Card>
              <Card className="rounded-2xl border-border/80">
                <CardContent className="p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Recent Reports
                  </p>
                  <p className="mt-1.5 text-lg font-bold text-navy-900">
                    {data.recentReports.length}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Uploaded in recent activity
                  </p>
                </CardContent>
              </Card>
              <Card className="rounded-2xl border-border/80">
                <CardContent className="p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Unread Alerts
                  </p>
                  <p className="mt-1.5 text-lg font-bold text-navy-900">
                    {data.unreadNotificationsCount}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {data.unreadNotificationsCount > 0 ? 'Needs review' : 'All caught up'}
                  </p>
                </CardContent>
              </Card>
              <Card className="rounded-2xl border-border/80">
                <CardContent className="p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Profile Readiness
                  </p>
                  <p className="mt-1.5 text-lg font-bold text-teal-700">
                    {data.profileCompletionPercentage}%
                  </p>
                  <Progress value={data.profileCompletionPercentage} className="mt-2 h-1.5" />
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
              {/* Upcoming Appointment */}
              <Card className="rounded-2xl border-border/80 lg:col-span-2">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Calendar className="h-4 w-4 text-teal-600" aria-hidden="true" />
                    Upcoming Appointment
                  </CardTitle>
                  <Button variant="ghost" size="sm" asChild>
                    <Link to="/patient/appointments">
                      All Appointments
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                </CardHeader>
                <CardContent>
                  {data.upcomingAppointment ? (
                    <div className="flex flex-col gap-4 rounded-xl border border-teal-200/70 bg-teal-50/30 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={data.upcomingAppointment.status} />
                          <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-navy-700 ring-1 ring-border">
                            {data.upcomingAppointment.mode === 'TELEHEALTH'
                              ? 'Telehealth Video'
                              : 'In-Person Visit'}
                          </span>
                        </div>
                        <p className="pt-0.5 text-base font-semibold text-navy-900">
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
                      <Button variant="outline" size="sm" className="bg-white" asChild>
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

              {/* Profile & Notifications Summary */}
              <div className="space-y-6">
                <Card className="rounded-2xl border-border/80">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-base">Health Profile</CardTitle>
                    <HeartPulse className="h-4 w-4 text-teal-600" aria-hidden="true" />
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Completion</span>
                      <span className="font-semibold text-navy-900">
                        {data.profileCompletionPercentage}%
                      </span>
                    </div>
                    <Progress value={data.profileCompletionPercentage} className="h-2" />
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Keeping allergies, medications, and emergency contacts current supports safer consultations.
                    </p>
                    <Button variant="outline" size="sm" className="w-full" asChild>
                      <Link to="/patient/health-profile">Update Health Profile</Link>
                    </Button>
                  </CardContent>
                </Card>

                <Card className="rounded-2xl border-border/80">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-base">Notifications</CardTitle>
                    <Bell className="h-4 w-4 text-teal-600" aria-hidden="true" />
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {data.unreadNotificationsCount > 0
                        ? `You have ${data.unreadNotificationsCount} unread notification(s) waiting.`
                        : 'You are all caught up with no unread alerts.'}
                    </p>
                    <Button variant="outline" size="sm" className="w-full" asChild>
                      <Link to="/patient/notifications">Open Notification Center</Link>
                    </Button>
                  </CardContent>
                </Card>
              </div>

              {/* Recent Medical Reports */}
              <Card className="rounded-2xl border-border/80 lg:col-span-3">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <FolderHeart className="h-4 w-4 text-teal-600" aria-hidden="true" />
                    Recent Medical Reports
                  </CardTitle>
                  <Button variant="ghost" size="sm" asChild>
                    <Link to="/patient/reports">
                      View All Reports
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                </CardHeader>
                <CardContent>
                  {data.recentReports.length > 0 ? (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {data.recentReports.map((report) => (
                        <Link
                          key={report.id}
                          to="/patient/reports"
                          className="flex flex-col justify-between gap-2.5 rounded-xl border border-border/80 bg-white p-3.5 transition-all hover:border-teal-300 hover:shadow-soft"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                              <FileSearch className="h-4 w-4" aria-hidden="true" />
                            </span>
                            <StatusBadge status={report.analysisStatus} />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-navy-900">
                              {report.fileName}
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {report.reportType || 'Medical Report'} · {formatDate(report.uploadedAt)}
                            </p>
                          </div>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <EmptyState
                      icon={FolderHeart}
                      title="No medical reports uploaded yet"
                      description="Upload a lab or diagnostic PDF to extract structured values and explanations."
                      action={
                        <div className="flex flex-wrap justify-center gap-2">
                          <Button variant="secondary" size="sm" asChild>
                            <Link to="/patient/reports">Upload Report</Link>
                          </Button>
                          <Button variant="outline" size="sm" asChild>
                            <Link to="/patient/assistant">Ask Health Assistant</Link>
                          </Button>
                        </div>
                      }
                    />
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </ServiceState>

      <MedicalDisclaimerBanner compact />
    </div>
  );
}
