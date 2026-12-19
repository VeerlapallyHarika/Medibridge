import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, MapPin, Phone, Search, Siren, Stethoscope } from 'lucide-react';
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

interface HospitalsDirectoryViewProps {
  detailBasePath: string;
}

export function HospitalsDirectoryView({ detailBasePath }: HospitalsDirectoryViewProps) {
  const [query, setQuery] = useState('');
  const [city, setCity] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [type, setType] = useState('ALL');
  const [emergencyOnly, setEmergencyOnly] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [appliedFilters, setAppliedFilters] = useState({
    query: '',
    city: '',
    specialty: '',
    type: 'ALL',
    emergencyOnly: false,
    verifiedOnly: false,
  });

  const { data, isLoading, error, refetch } = useApiQuery(
    () =>
      publicService.searchHospitals({
        query: appliedFilters.query || undefined,
        city: appliedFilters.city || undefined,
        specialty: appliedFilters.specialty || undefined,
        type: appliedFilters.type !== 'ALL' ? appliedFilters.type : undefined,
        emergencyAvailable: appliedFilters.emergencyOnly ? true : undefined,
        verifiedOnly: appliedFilters.verifiedOnly ? true : undefined,
        page,
        pageSize: 12,
      }),
    [appliedFilters, page],
  );

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedFilters({ query, city, specialty, type, emergencyOnly, verifiedOnly });
  };

  const handleResetFilters = () => {
    setQuery('');
    setCity('');
    setSpecialty('');
    setType('ALL');
    setEmergencyOnly(false);
    setVerifiedOnly(false);
    setPage(1);
    setAppliedFilters({
      query: '',
      city: '',
      specialty: '',
      type: 'ALL',
      emergencyOnly: false,
      verifiedOnly: false,
    });
  };

  const hospitals = data?.items ?? [];

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="p-5">
          <form onSubmit={handleApplyFilters} className="space-y-4">
            <div className="grid gap-3 md:grid-cols-4">
              <div className="md:col-span-2">
                <Label htmlFor="hospital-search" className="sr-only">
                  Search hospitals
                </Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="hospital-search"
                    placeholder="Search hospital name, department, or service..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="pl-9"
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="hospital-city" className="sr-only">
                  Location
                </Label>
                <Input
                  id="hospital-city"
                  placeholder="Location / city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="hospital-specialty" className="sr-only">
                  Specialty or department
                </Label>
                <Input
                  id="hospital-specialty"
                  placeholder="Specialty / department"
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border/70 pt-4">
              <div className="flex flex-wrap items-center gap-5">
                <div className="w-48">
                  <Select value={type} onValueChange={setType}>
                    <SelectTrigger aria-label="Facility type">
                      <SelectValue placeholder="Facility type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Facility Types</SelectItem>
                      <SelectItem value="GENERAL">General Hospital</SelectItem>
                      <SelectItem value="SPECIALTY">Specialty Center</SelectItem>
                      <SelectItem value="TEACHING">Teaching Hospital</SelectItem>
                      <SelectItem value="CLINIC">Outpatient Clinic</SelectItem>
                      <SelectItem value="DIAGNOSTIC_CENTER">Diagnostic Center</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <label className="flex items-center gap-2 text-sm text-navy-800 cursor-pointer">
                  <Checkbox
                    checked={emergencyOnly}
                    onCheckedChange={(checked) => setEmergencyOnly(Boolean(checked))}
                  />
                  <span>24/7 Emergency Care</span>
                </label>

                <label className="flex items-center gap-2 text-sm text-navy-800 cursor-pointer">
                  <Checkbox
                    checked={verifiedOnly}
                    onCheckedChange={(checked) => setVerifiedOnly(Boolean(checked))}
                  />
                  <span>Verified Hospitals Only</span>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={handleResetFilters}>
                  Reset
                </Button>
                <Button type="submit" variant="secondary" size="sm">
                  Search Hospitals
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={hospitals.length === 0}
        emptyIcon={Building2}
        emptyTitle="No hospitals available for the current criteria"
        emptyDescription="No verified hospital records matched your filters, or hospitals have not yet been onboarded in the backend directory."
        emptyAction={
          <Button variant="outline" size="sm" onClick={handleResetFilters}>
            Clear Filters
          </Button>
        }
        onRetry={() => void refetch()}
      >
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {hospitals.map((hospital) => (
            <Card key={hospital.id} className="flex flex-col justify-between transition-shadow hover:shadow-card">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <Badge variant="outline" className="text-[11px]">
                    {hospital.type.replace(/_/g, ' ')}
                  </Badge>
                  <StatusBadge status={hospital.verificationStatus} />
                </div>
                <CardTitle className="mt-2 text-lg">
                  <Link
                    to={`${detailBasePath}/${hospital.id}`}
                    className="hover:text-teal-700 hover:underline"
                  >
                    {hospital.name}
                  </Link>
                </CardTitle>
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-teal-600" aria-hidden="true" />
                  <span>
                    {hospital.addressLine}, {hospital.city}, {hospital.state}
                  </span>
                </p>
              </CardHeader>

              <CardContent className="flex flex-1 flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {hospital.emergencyAvailable && (
                      <Badge variant="destructive" className="text-[11px]">
                        <Siren className="h-3 w-3" aria-hidden="true" />
                        Emergency Care
                      </Badge>
                    )}
                    {hospital.telehealthSupported && (
                      <Badge variant="secondary" className="text-[11px]">
                        Telehealth Enabled
                      </Badge>
                    )}
                  </div>

                  {hospital.specialties.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {hospital.specialties.slice(0, 4).map((spec) => (
                        <span
                          key={spec}
                          className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs text-navy-700"
                        >
                          <Stethoscope className="h-3 w-3 text-teal-600" aria-hidden="true" />
                          {spec}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-border/70 pt-3">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                    {hospital.phone}
                  </span>
                  <Button variant="outline" size="sm" asChild>
                    <Link to={`${detailBasePath}/${hospital.id}`}>View Profile</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {data && data.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-border pt-4">
            <p className="text-xs text-muted-foreground">
              Page {data.page} of {data.totalPages} ({data.totalItems} hospitals)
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
