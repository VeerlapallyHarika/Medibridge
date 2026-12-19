import { Link } from 'react-router-dom';
import {
  Building2,
  Clock,
  Globe,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import { publicService } from '@/services/api/publicService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface HospitalProfileViewProps {
  hospitalId: string;
  doctorDetailBasePath: string;
  bookingBasePath?: string;
}

const valueOrNA = (v?: string | number | null) => {
  if (v === null || v === undefined) return 'Not available';
  const s = String(v).trim();
  return s ? s : 'Not available';
};

const formatExperience = (yearsOfExperience?: number | null, experienceText?: string | null) => {
  const text = experienceText?.trim();
  if (text) return text;
  if (typeof yearsOfExperience === 'number' && Number.isFinite(yearsOfExperience) && yearsOfExperience > 0) {
    return `${yearsOfExperience} yrs exp`;
  }
  return 'Experience not available';
};

const formatFacilityType = (type?: string | null, listingStatus?: string | null) => {
  const t = type?.trim();
  if (!t) return 'Not available';
  // Generic default is not a source-confirmed facility fact for source-listed directory records.
  if (listingStatus === 'SOURCE_LISTED' && t.toUpperCase() === 'GENERAL') return 'Not available';
  return t.replace(/_/g, ' ');
};

const uniqueUrls = (urls: Array<string | null | undefined>) => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const url of urls) {
    const trimmed = url?.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
};

export function HospitalProfileView({
  hospitalId,
  doctorDetailBasePath,
  bookingBasePath,
}: HospitalProfileViewProps) {
  const {
    data: hospital,
    isLoading,
    error,
    refetch,
  } = useApiQuery(() => publicService.getHospitalById(hospitalId), [hospitalId]);

  const { data: doctorsPage } = useApiQuery(
    () => publicService.searchDoctors({ hospitalId, pageSize: 20 }),
    [hospitalId],
  );

  return (
    <ServiceState
      isLoading={isLoading}
      error={error}
      isEmpty={!hospital}
      emptyIcon={Building2}
      emptyTitle="Hospital not found"
      emptyDescription="The requested hospital profile could not be retrieved."
      onRetry={() => void refetch()}
    >
      {hospital && (() => {
        const doctors = doctorsPage?.items ?? [];
        const officialDepartments = hospital.departments ?? [];
        const hospitalSpecialties = hospital.specialties ?? [];
        const derivedDoctorSpecialties = Array.from(
          new Set(
            doctors
              .map((d) => d.specialty?.trim())
              .filter((s): s is string => Boolean(s)),
          ),
        ).sort((a, b) => a.localeCompare(b));
        const showDerivedSpecialties = officialDepartments.length === 0 && derivedDoctorSpecialties.length > 0;
        const sourceUrls = uniqueUrls([hospital.sourceUrl, ...(hospital.directorySourceUrls ?? [])]);

        return (
        <div className="space-y-6">
          <Card>
            <CardContent className="p-6">
              <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-2xl font-bold text-navy-900">{hospital.name}</h2>
                    {hospital.listingStatus === 'SOURCE_LISTED' ? <Badge variant="outline">Source-listed directory</Badge> : <StatusBadge status={hospital.verificationStatus} />}
                    {hospital.emergencyAvailable && <Badge variant="success">24/7 Emergency</Badge>}
                  </div>
                  {hospital.branchName && <p className="text-sm text-muted-foreground">Branch: {hospital.branchName}</p>}
                  <p className="text-sm text-muted-foreground">{hospital.description || 'No description available.'}</p>

                  <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-navy-700">
                    <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4 text-teal-600" />{hospital.addressLine}, {hospital.city}, {hospital.state}</span>
                    <span className="inline-flex items-center gap-1.5"><Phone className="h-4 w-4 text-teal-600" />{valueOrNA(hospital.phone)}</span>
                    {hospital.email && <span className="inline-flex items-center gap-1.5"><Mail className="h-4 w-4 text-teal-600" />{hospital.email}</span>}
                    {hospital.website && <a href={hospital.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-teal-700 hover:underline"><Globe className="h-4 w-4" />Website</a>}
                  </div>

                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5" />Source: {valueOrNA(hospital.sourceName)}</span>
                    {sourceUrls.length > 0 ? (
                      sourceUrls.map((url, index) => (
                        <a key={url} href={url} target="_blank" rel="noreferrer" className="text-teal-700 hover:underline">
                          {sourceUrls.length === 1 ? 'Official source' : `Official source ${index + 1}`}
                        </a>
                      ))
                    ) : (
                      <span>Official source: Not available</span>
                    )}
                    <span>Last verified: {hospital.lastVerifiedAt ? new Date(hospital.lastVerifiedAt).toLocaleDateString() : 'Not available'}</span>
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-slate-50 p-4 text-sm">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Facility Details</p>
                  <dl className="mt-3 space-y-1.5">
                    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Type</dt><dd className="font-medium">{formatFacilityType(hospital.type, hospital.listingStatus)}</dd></div>
                    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Bed capacity</dt><dd className="font-medium">{hospital.bedCapacity ?? 'Not available'}</dd></div>
                    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Hours</dt><dd className="font-medium">{valueOrNA(hospital.operatingHours)}</dd></div>
                  </dl>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-1">
              <CardHeader><CardTitle className="text-base">Departments &amp; Specialties</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Departments</p>
                  <div className="space-y-2">
                    {officialDepartments.length > 0 ? officialDepartments.map((dept) => (
                      <div key={dept.id} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm">
                        <span className="font-medium text-navy-900">{dept.name}</span>
                        <span className="text-xs text-muted-foreground">{dept.doctorCount ?? 0} clinicians</span>
                      </div>
                    )) : <p className="text-sm text-muted-foreground">Not available.</p>}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Hospital specialties</p>
                  <div className="flex flex-wrap gap-1.5">
                    {hospitalSpecialties.length > 0 ? hospitalSpecialties.map((s) => <Badge key={s} variant="secondary">{s}</Badge>) : <p className="text-sm text-muted-foreground">Not available.</p>}
                  </div>
                </div>

                {showDerivedSpecialties && (
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Specialties represented by listed doctors</p>
                    <p className="mb-2 text-xs text-muted-foreground">Derived from associated doctor profiles; not confirmed as official hospital departments.</p>
                    <div className="flex flex-wrap gap-1.5">
                      {derivedDoctorSpecialties.map((s) => <Badge key={s} variant="outline">{s}</Badge>)}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base"><Stethoscope className="h-4 w-4 text-teal-600" />Associated Doctors</CardTitle>
              </CardHeader>
              <CardContent>
                {doctors.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground">No doctor profiles are currently listed for this hospital.</p>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {doctors.map((doc) => {
                      const bookable = Boolean(doc.bookableOnMediBridge && doc.registeredOnMediBridge);
                      const directoryOnly = doc.registeredOnMediBridge === false || doc.listingType === 'DIRECTORY';
                      const doctorContact = doc.publicContactPhone || doc.publicContactEmail || doc.publicContactWebsite;
                      const hospitalContact = hospital.phone || hospital.email || hospital.website;
                      const contactValue = doctorContact || hospitalContact || 'Not available';
                      const contactLabel = doctorContact ? 'Contact' : (hospitalContact ? 'Hospital contact' : 'Contact');
                      return (
                        <div key={doc.id} className="flex flex-col justify-between rounded-xl border border-border p-4">
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <Link to={`${doctorDetailBasePath}/${doc.id}`} className="font-semibold text-navy-900 hover:text-teal-700 hover:underline">{doc.fullName || 'Not available'}</Link>
                              {!directoryOnly && <StatusBadge status={doc.verificationStatus} />}
                            </div>
                            <p className="text-xs font-medium text-teal-700">{doc.specialty || 'Not available'}</p>
                            <p className="mt-1 text-xs text-muted-foreground">{(doc.qualifications || 'Qualifications: Not available')} &middot; {formatExperience(doc.yearsOfExperience, doc.experienceText)}</p>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              <Badge variant={directoryOnly ? 'muted' : 'info'} className="text-[11px]">{directoryOnly ? 'Directory listing' : 'Registered on MediBridge'}</Badge>
                              <Badge variant={bookable ? 'success' : 'muted'} className="text-[11px]">{bookable ? 'Accepting MediBridge bookings' : directoryOnly ? 'Contact provider directly' : 'Not accepting online bookings'}</Badge>
                              {doc.nextAvailableSlot && bookable && <Badge variant="outline" className="text-[11px]"><Clock className="mr-1 h-3 w-3" />Next: {new Date(doc.nextAvailableSlot).toLocaleString()}</Badge>}
                            </div>
                            {directoryOnly && <p className="mt-2 text-xs text-muted-foreground">{contactLabel}: {contactValue}</p>}
                          </div>
                          <div className="mt-4 flex items-center gap-2">
                            <Button variant="outline" size="sm" asChild><Link to={`${doctorDetailBasePath}/${doc.id}`}>Profile</Link></Button>
                            {bookingBasePath && bookable && <Button variant="secondary" size="sm" asChild><Link to={`${bookingBasePath}/${doc.id}`}>Book Appointment</Link></Button>}
                            {bookingBasePath && !bookable && <Button variant="secondary" size="sm" asChild><Link to={`${bookingBasePath}/${doc.id}`}>Request Appointment</Link></Button>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
        );
      })()}
    </ServiceState>
  );
}
