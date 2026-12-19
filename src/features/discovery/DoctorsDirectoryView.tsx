import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Calendar, MapPin, Search, Stethoscope, Video } from 'lucide-react';
import { publicService } from '@/services/api/publicService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { getInitials } from '@/lib/utils';

interface DoctorsDirectoryViewProps {
  detailBasePath: string;
  bookingBasePath?: string;
}

export function DoctorsDirectoryView({
  detailBasePath,
  bookingBasePath,
}: DoctorsDirectoryViewProps) {
  const [query, setQuery] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [city, setCity] = useState('');
  const [hospitalId, setHospitalId] = useState('ALL');
  const [mode, setMode] = useState('ALL');
  const [acceptingOnly, setAcceptingOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [appliedFilters, setAppliedFilters] = useState({
    query: '',
    specialty: '',
    city: '',
    hospitalId: 'ALL',
    mode: 'ALL',
    acceptingOnly: false,
  });

  const { data: hospitalsPage } = useApiQuery(
    () => publicService.searchHospitals({ pageSize: 100 }),
    [],
  );
  const hospitalOptions = hospitalsPage?.items ?? [];

  const { data, isLoading, error, refetch } = useApiQuery(
    () =>
      publicService.searchDoctors({
        query: appliedFilters.query || undefined,
        specialty: appliedFilters.specialty || undefined,
        city: appliedFilters.city || undefined,
        hospitalId: appliedFilters.hospitalId !== 'ALL' ? appliedFilters.hospitalId : undefined,
        mode: appliedFilters.mode !== 'ALL' ? appliedFilters.mode : undefined,
        acceptingNewPatients: appliedFilters.acceptingOnly ? true : undefined,
        page,
        pageSize: 12,
      }),
    [appliedFilters, page],
  );

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedFilters({ query, specialty, city, hospitalId, mode, acceptingOnly });
  };

  const handleResetFilters = () => {
    setQuery('');
    setSpecialty('');
    setCity('');
    setHospitalId('ALL');
    setMode('ALL');
    setAcceptingOnly(false);
    setPage(1);
    setAppliedFilters({
      query: '',
      specialty: '',
      city: '',
      hospitalId: 'ALL',
      mode: 'ALL',
      acceptingOnly: false,
    });
  };

  const doctors = data?.items ?? [];

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="p-5">
          <form onSubmit={handleApplyFilters} className="space-y-4">
            <div className="grid gap-3 md:grid-cols-4">
              <div className="md:col-span-2">
                <Label htmlFor="doctor-search" className="sr-only">
                  Search doctors
                </Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="doctor-search"
                    placeholder="Search doctor name, condition, or hospital..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="pl-9"
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="doctor-specialty" className="sr-only">
                  Specialty
                </Label>
                <Input
                  id="doctor-specialty"
                  placeholder="Specialty / department"
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="doctor-city" className="sr-only">
                  Location
                </Label>
                <Input
                  id="doctor-city"
                  placeholder="City / location"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border/70 pt-4">
              <div className="flex flex-wrap items-center gap-5">
                <div className="w-56">
                  <Select value={hospitalId} onValueChange={setHospitalId}>
                    <SelectTrigger aria-label="Hospital affiliation">
                      <SelectValue placeholder="Hospital affiliation" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Hospital Affiliations</SelectItem>
                      {hospitalOptions.map((h) => (
                        <SelectItem key={h.id} value={h.id}>
                          {h.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="w-48">
                  <Select value={mode} onValueChange={setMode}>
                    <SelectTrigger aria-label="Consultation mode">
                      <SelectValue placeholder="Consultation mode" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Consultation Modes</SelectItem>
                      <SelectItem value="IN_PERSON">In-Person Visit</SelectItem>
                      <SelectItem value="TELEHEALTH">Telehealth Video</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-sm text-navy-800">
                  <Checkbox
                    checked={acceptingOnly}
                    onCheckedChange={(checked) => setAcceptingOnly(Boolean(checked))}
                  />
                  <span>Available / Accepting New Patients</span>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={handleResetFilters}>
                  Reset
                </Button>
                <Button type="submit" variant="secondary" size="sm">
                  Search Doctors
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={doctors.length === 0}
        emptyIcon={Stethoscope}
        emptyTitle="No verified clinicians matched your criteria"
        emptyDescription="Adjust your specialty, city, or consultation mode filters, or check back once clinicians complete credential verification."
        emptyAction={
          <Button variant="outline" size="sm" onClick={handleResetFilters}>
            Clear Filters
          </Button>
        }
        onRetry={() => void refetch()}
      >
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {doctors.map((doctor) => (
            <Card key={doctor.id} className="flex flex-col justify-between transition-shadow hover:shadow-card">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-navy-900 text-sm font-semibold text-white">
                      {getInitials(doctor.fullName)}
                    </div>
                    <div>
                      <CardTitle className="text-base">
                        <Link
                          to={`${detailBasePath}/${doctor.id}`}
                          className="hover:text-teal-700 hover:underline"
                        >
                          {doctor.fullName}
                        </Link>
                      </CardTitle>
                      <p className="text-xs font-medium text-teal-700">{doctor.specialty}</p>
                    </div>
                  </div>
                  <StatusBadge status={doctor.verificationStatus} />
                </div>
              </CardHeader>

              <CardContent className="flex flex-1 flex-col justify-between space-y-4">
                <div className="space-y-2 text-xs text-muted-foreground">
                  <p className="font-medium text-navy-800">
                    {doctor.qualifications} &middot; {doctor.yearsOfExperience} yrs experience
                  </p>
                  {doctor.hospitalName && (
                    <p className="flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5 shrink-0 text-navy-500" aria-hidden="true" />
                      <span>{doctor.hospitalName}</span>
                    </p>
                  )}
                  {doctor.city && (
                    <p className="flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-navy-500" aria-hidden="true" />
                      <span>{doctor.city}</span>
                    </p>
                  )}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {doctor.consultationModes.map((m) => (
                      <Badge key={m} variant="outline" className="text-[11px]">
                        {m === 'TELEHEALTH' && <Video className="h-3 w-3 text-teal-600" aria-hidden="true" />}
                        {m === 'IN_PERSON' ? 'In-Person' : 'Telehealth'}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                  <Button variant="outline" size="sm" asChild>
                    <Link to={`${detailBasePath}/${doctor.id}`}>View Profile</Link>
                  </Button>
                  {bookingBasePath ? (
                    <Button variant="secondary" size="sm" asChild>
                      <Link to={`${bookingBasePath}/${doctor.id}`}>
                        <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                        Book Visit
                      </Link>
                    </Button>
                  ) : (
                    <Button variant="secondary" size="sm" asChild>
                      <Link to={`/login?redirect=/patient/appointments/book/${doctor.id}`}>
                        Book Visit
                      </Link>
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {data && data.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-border pt-4">
            <p className="text-xs text-muted-foreground">
              Page {data.page} of {data.totalPages} ({data.totalItems} clinicians)
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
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
