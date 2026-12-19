import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, ShieldCheck, Users } from 'lucide-react';
import { doctorService } from '@/services/api/doctorService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatDate } from '@/lib/utils';

export function AuthorizedPatientsPage() {
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');

  const { data, isLoading, error, refetch } = useApiQuery(
    () => doctorService.getAuthorizedPatients(appliedQuery || undefined),
    [appliedQuery],
  );

  const patients = data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Authorized Patients"
        description="View clinical profiles and shared medical reports only for patients who have authorized your care."
      />

      <Card>
        <CardContent className="p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(query);
            }}
            className="flex gap-2.5"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search authorized patient by name..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <Button type="submit" variant="outline">
              Search
            </Button>
          </form>
        </CardContent>
      </Card>

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={patients.length === 0}
        emptyIcon={Users}
        emptyTitle="No authorized patients found"
        emptyDescription="Patients appear here once they book an appointment or authorize access to their clinical details."
        onRetry={() => void refetch()}
      >
        <div className="grid gap-4 md:grid-cols-2">
          {patients.map((patient) => (
            <Card key={patient.patientId}>
              <CardContent className="flex items-start justify-between gap-4 p-5">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-navy-900">{patient.fullName}</h3>
                    <Badge variant="secondary">
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      Authorized
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {patient.age ? `${patient.age} yrs · ` : ''}
                    {patient.gender || 'Gender not specified'}
                    {patient.bloodGroup ? ` · Blood Group ${patient.bloodGroup}` : ''}
                  </p>
                  {patient.lastAppointmentAt && (
                    <p className="text-xs text-muted-foreground">
                      Last consultation: {formatDate(patient.lastAppointmentAt)}
                    </p>
                  )}
                </div>
                <Button variant="outline" size="sm" asChild>
                  <Link to={`/doctor/patients/${patient.patientId}`}>Open Record</Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      </ServiceState>
    </div>
  );
}
