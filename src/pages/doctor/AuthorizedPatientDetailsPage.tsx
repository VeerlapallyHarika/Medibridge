import { Link, useParams } from 'react-router-dom';
import { FileText, HeartPulse, ShieldCheck, UserCheck } from 'lucide-react';
import { doctorService } from '@/services/api/doctorService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDate, formatDateTime } from '@/lib/utils';

export function AuthorizedPatientDetailsPage() {
  const { patientId = '' } = useParams();

  const { data, isLoading, error, refetch } = useApiQuery(
    () => doctorService.getAuthorizedPatientDetail(patientId),
    [patientId],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Authorized Patient Details"
        breadcrumbs={[
          { label: 'Authorized Patients', href: '/doctor/patients' },
          { label: data?.summary.fullName || 'Patient Record' },
        ]}
      />

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={!data}
        emptyIcon={UserCheck}
        emptyTitle="Patient details unavailable"
        emptyDescription="You may not have active consent to view this patient record."
        onRetry={() => void refetch()}
      >
        {data && (
          <div className="space-y-6">
            <Card>
              <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h2 className="text-xl font-bold text-navy-900">{data.summary.fullName}</h2>
                    <Badge variant="success">
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      Authorized Scope
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Consent scope: {data.summary.consentScope.join(', ') || 'Active Consultation'}
                    {data.summary.consentGrantedAt
                      ? ` · Granted ${formatDate(data.summary.consentGrantedAt)}`
                      : ''}
                  </p>
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <HeartPulse className="h-4 w-4 text-teal-600" aria-hidden="true" />
                    <CardTitle className="text-base">Health Profile</CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  {data.healthProfile ? (
                    <>
                      <div className="grid grid-cols-3 gap-3 rounded-lg bg-muted/40 p-3 text-xs">
                        <div>
                          <span className="text-muted-foreground">Blood Group</span>
                          <p className="font-semibold text-navy-900">
                            {data.healthProfile.bloodGroup || '—'}
                          </p>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Height</span>
                          <p className="font-semibold text-navy-900">
                            {data.healthProfile.heightCm ? `${data.healthProfile.heightCm} cm` : '—'}
                          </p>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Weight</span>
                          <p className="font-semibold text-navy-900">
                            {data.healthProfile.weightKg ? `${data.healthProfile.weightKg} kg` : '—'}
                          </p>
                        </div>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">Allergies</p>
                        <p className="mt-0.5 text-navy-900">
                          {data.healthProfile.allergies.join(', ') || 'None reported'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">
                          Chronic Conditions
                        </p>
                        <p className="mt-0.5 text-navy-900">
                          {data.healthProfile.chronicConditions.join(', ') || 'None reported'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">
                          Current Medications
                        </p>
                        <p className="mt-0.5 text-navy-900">
                          {data.healthProfile.currentMedications.join(', ') || 'None reported'}
                        </p>
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Patient has not completed a health profile yet.
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-navy-700" aria-hidden="true" />
                    <CardTitle className="text-base">Shared Medical Reports</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  {data.sharedReports.length > 0 ? (
                    <div className="space-y-3">
                      {data.sharedReports.map((rep) => (
                        <div key={rep.id} className="rounded-lg border border-border p-3 text-sm">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-semibold text-navy-900">{rep.fileName}</p>
                            <StatusBadge status={rep.analysisStatus} />
                          </div>
                          {rep.summary && (
                            <p className="mt-1 text-xs text-muted-foreground">{rep.summary}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      No medical reports have been shared for this patient.
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Recent Appointments &amp; Notes</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.recentAppointments.length > 0 ? (
                  data.recentAppointments.map((apt) => (
                    <div
                      key={apt.id}
                      className="flex flex-col gap-2 rounded-lg border border-border p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={apt.status} />
                          <span className="text-xs font-medium text-teal-700">
                            {formatDateTime(apt.scheduledAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-navy-900">{apt.reasonForVisit}</p>
                      </div>
                      <Button variant="outline" size="sm" asChild>
                        <Link to={`/doctor/appointments/${apt.id}/notes`}>
                          Write / View Note
                        </Link>
                      </Button>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">No prior appointments recorded.</p>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </ServiceState>
    </div>
  );
}
