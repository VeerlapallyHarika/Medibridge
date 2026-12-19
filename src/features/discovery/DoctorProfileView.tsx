import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, Building2, Calendar, Clock, Globe, Languages, MapPin, Phone, ShieldCheck, Stethoscope, Video } from 'lucide-react';
import { publicService } from '@/services/api/publicService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { ConsultationMode, TimeSlotOption } from '@/types/healthcare';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getInitials } from '@/lib/utils';

interface DoctorProfileViewProps {
  doctorId: string;
  hospitalDetailBasePath: string;
  bookingPath?: string;
}

const valueOrNA = (v?: string | null) => (v && v.trim() ? v : 'Not available');
const formatExperience = (yearsOfExperience?: number | null, experienceText?: string | null) => {
  const text = experienceText?.trim();
  if (text) return text;
  if (typeof yearsOfExperience === 'number' && Number.isFinite(yearsOfExperience) && yearsOfExperience > 0) {
    return `${yearsOfExperience} years clinical experience`;
  }
  return 'Experience not available';
};

export function DoctorProfileView({ doctorId, hospitalDetailBasePath, bookingPath }: DoctorProfileViewProps) {
  const { data: doctor, isLoading, error, refetch } = useApiQuery(() => publicService.getDoctorById(doctorId), [doctorId]);
  const [slotDate, setSlotDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [slotMode, setSlotMode] = useState<ConsultationMode | 'ALL'>('ALL');
  const [slots, setSlots] = useState<TimeSlotOption[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);

  const isBookable = Boolean(doctor?.bookableOnMediBridge && doctor?.registeredOnMediBridge);
  const isDirectoryOnly = doctor?.registeredOnMediBridge === false || doctor?.listingType === 'DIRECTORY';
  const missingDoctorContact = !doctor?.publicContactPhone && !doctor?.publicContactEmail && !doctor?.publicContactWebsite;
  const { data: hospitalForContact } = useApiQuery(
    () => publicService.getHospitalById(doctor!.hospitalId!),
    [doctor?.hospitalId],
    Boolean(isDirectoryOnly && doctor?.hospitalId && missingDoctorContact),
  );

  useEffect(() => {
    if (!doctorId || !slotDate || !isBookable) {
      setSlots([]);
      setSlotsLoading(false);
      setSlotsError(null);
      return;
    }
    let active = true;
    setSlotsLoading(true);
    setSlotsError(null);
    publicService
      .getDoctorAvailableSlots(doctorId, slotDate, slotMode === 'ALL' ? undefined : slotMode)
      .then((res) => { if (active) setSlots(res); })
      .catch((err: { message?: string }) => { if (active) { setSlots([]); setSlotsError(err.message || 'Unable to load available slots.'); } })
      .finally(() => { if (active) setSlotsLoading(false); });
    return () => { active = false; };
  }, [doctorId, slotDate, slotMode, isBookable]);

  return (
    <ServiceState isLoading={isLoading} error={error} isEmpty={!doctor} emptyIcon={Stethoscope} emptyTitle="Doctor profile not found" emptyDescription="The requested clinician profile could not be retrieved." onRetry={() => void refetch()}>
      {doctor && (
        <div className="space-y-6">
          <Card>
            <CardContent className="p-6">
              <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
                <div className="flex items-start gap-4">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-clinical-gradient text-lg font-bold text-white shadow-soft">
                    {getInitials(doctor.fullName || 'Doctor')}
                  </div>
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-2xl font-bold text-navy-900">{valueOrNA(doctor.fullName)}</h2>
                      {!isDirectoryOnly && <StatusBadge status={doctor.verificationStatus} />}
                      <Badge variant={isDirectoryOnly ? 'muted' : 'info'}>{isDirectoryOnly ? 'Directory Listing' : 'Registered on MediBridge'}</Badge>
                      {isDirectoryOnly && <Badge variant="outline">Source-listed (not MediBridge verified)</Badge>}
                    </div>
                    <p className="text-sm font-semibold text-teal-700">{valueOrNA(doctor.specialty)}</p>
                    {doctor.designation && <p className="text-sm text-navy-800">{doctor.designation}</p>}
                    <p className="text-sm text-muted-foreground">{valueOrNA(doctor.qualifications)} &middot; {formatExperience(doctor.yearsOfExperience, doctor.experienceText)}</p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {(doctor.consultationModes ?? []).map((mode) => (
                        <Badge key={mode} variant="outline">
                          {mode === 'TELEHEALTH' && <Video className="h-3 w-3 text-teal-600" aria-hidden="true" />}
                          {mode === 'IN_PERSON' ? 'In-Person Consultation' : 'Telehealth Video'}
                        </Badge>
                      ))}
                      <Badge variant={isBookable ? 'success' : 'muted'}>
                        {isBookable ? 'Accepting MediBridge Bookings' : isDirectoryOnly ? 'Directory listing (contact provider directly)' : 'Not accepting online bookings'}
                      </Badge>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:items-end">
                  <p className="text-sm font-semibold text-navy-900">Consultation Fee: {doctor.consultationFee ? `${doctor.currency || 'USD'} ${doctor.consultationFee}` : 'Not available'}</p>
                  {isBookable ? (
                    <Button variant="secondary" size="lg" asChild>
                      <Link to={bookingPath || `/login?redirect=/patient/appointments/book/${doctor.id}`}>
                        <Calendar className="h-4 w-4" aria-hidden="true" />
                        Book Appointment
                      </Link>
                    </Button>
                  ) : (
                    <div className="space-y-2 sm:text-right">
                      <Button variant="secondary" size="lg" asChild>
                        <Link to={bookingPath || `/login?redirect=/patient/appointments/book/${doctor.id}`}>
                          <Calendar className="h-4 w-4" aria-hidden="true" />
                          Request Appointment
                        </Link>
                      </Button>
                      <p className="max-w-xs text-xs text-muted-foreground">
                        {isDirectoryOnly
                          ? 'This submits a request (not a confirmed appointment). The hospital/provider must confirm availability.'
                          : 'This submits a request for confirmation. Real-time slot booking is unavailable for this doctor right now.'}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-6 md:grid-cols-3">
            <Card className="md:col-span-2">
              <CardHeader><CardTitle className="text-base">Clinical Biography &amp; Focus</CardTitle></CardHeader>
              <CardContent className="space-y-4 text-sm leading-relaxed text-navy-800">
                <p>{doctor.bio || 'No biography has been published by this clinician yet.'}</p>
                {doctor.subSpecialties && doctor.subSpecialties.length > 0 && (
                  <div>
                    <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Clinical Areas of Focus</h4>
                    <div className="flex flex-wrap gap-1.5">{doctor.subSpecialties.map((sub) => <Badge key={sub} variant="secondary">{sub}</Badge>)}</div>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Credentials &amp; Practice</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm text-navy-700">
                <div className="flex items-start gap-2.5"><Building2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" /><div><p className="text-xs text-muted-foreground">Affiliated Hospital</p>{doctor.hospitalId ? <Link to={`${hospitalDetailBasePath}/${doctor.hospitalId}`} className="font-medium text-teal-700 hover:underline">{valueOrNA(doctor.hospitalName)}</Link> : <p className="font-medium">{valueOrNA(doctor.hospitalName)}</p>}</div></div>
                <div className="flex items-start gap-2.5"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" /><div><p className="text-xs text-muted-foreground">Location</p><p className="font-medium">{valueOrNA(doctor.city)}</p></div></div>
                <div className="flex items-start gap-2.5"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" /><div><p className="text-xs text-muted-foreground">Licensing Authority</p><p className="font-medium">{valueOrNA(doctor.licensingAuthority)}</p></div></div>
                <div className="flex items-start gap-2.5"><Award className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" /><div><p className="text-xs text-muted-foreground">Qualifications</p><p className="font-medium">{valueOrNA(doctor.qualifications)}</p></div></div>
                <div className="flex items-start gap-2.5"><Languages className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" /><div><p className="text-xs text-muted-foreground">Languages</p><p className="font-medium">{doctor.languages && doctor.languages.length > 0 ? doctor.languages.join(', ') : 'Not available'}</p></div></div>
                <div className="border-t border-border pt-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Source & Verification</p>
                  <p className="mt-2 text-xs text-muted-foreground">Source: {valueOrNA(doctor.sourceName)}</p>
                  {doctor.sourceUrl ? <a href={doctor.sourceUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-teal-700 hover:underline"><Globe className="h-3.5 w-3.5" />Official source</a> : <p className="mt-1 text-xs text-muted-foreground">Official source: Not available</p>}
                  <p className="mt-1 text-xs text-muted-foreground">Last verified: {doctor.lastVerifiedAt ? new Date(doctor.lastVerifiedAt).toLocaleDateString() : 'Not available'}</p>
                </div>
              </CardContent>
            </Card>
          </div>

          {isDirectoryOnly && (
            <Card>
              <CardHeader><CardTitle className="text-base">Directory Listing & Contact</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm text-navy-700">
                <p className="text-sm text-muted-foreground">This doctor is listed from a publicly available hospital/professional source. They are <strong>not registered on MediBridge</strong> and are <strong>not MediBridge-credential-verified</strong>. No availability, fees, or booking slots are fabricated.</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div><p className="text-xs text-muted-foreground">MediBridge registered</p><p className="font-medium">No</p></div>
                  <div><p className="text-xs text-muted-foreground">MediBridge credential verified</p><p className="font-medium">No</p></div>
                  <div><p className="text-xs text-muted-foreground">Live MediBridge availability</p><p className="font-medium">No</p></div>
                  <div><p className="text-xs text-muted-foreground">MediBridge booking</p><p className="font-medium">Disabled (contact hospital)</p></div>
                </div>
                {doctor.publishedConsultationWindow && (
                  <div className="rounded-lg border border-border bg-slate-50 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Published consultation window (source-listed)</p>
                    <p className="mt-1 font-medium">{doctor.publishedConsultationWindow}</p>
                    <p className="mt-1 text-xs text-muted-foreground">This is not live MediBridge availability. Confirm directly with the hospital before visiting.</p>
                  </div>
                )}
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  <span className="inline-flex items-center gap-2"><Phone className="h-4 w-4 text-teal-600" />{valueOrNA(doctor.publicContactPhone || (missingDoctorContact ? hospitalForContact?.phone : null))}</span>
                  <span className="inline-flex items-center gap-2"><Globe className="h-4 w-4 text-teal-600" />{(doctor.publicContactWebsite || (missingDoctorContact ? hospitalForContact?.website : null)) ? <a href={(doctor.publicContactWebsite || (missingDoctorContact ? hospitalForContact?.website : undefined)) as string} target="_blank" rel="noreferrer" className="text-teal-700 hover:underline">Hospital website / enquiry</a> : 'Not available'}</span>
                  <span className="inline-flex items-center gap-2"><Award className="h-4 w-4 text-teal-600" />{valueOrNA(doctor.publicContactEmail || (missingDoctorContact ? hospitalForContact?.email : null))}</span>
                </div>
                {missingDoctorContact && (
                  <p className="text-xs text-muted-foreground">
                    {hospitalForContact
                      ? 'Individual doctor contact details are not available. Hospital contact information is shown above where available.'
                      : 'Individual doctor contact details are not available. Use the hospital contact details on the hospital profile.'}
                  </p>
                )}
                {doctor.hospitalId && (
                  <div className="pt-1">
                    <Button variant="outline" size="sm" asChild>
                      <Link to={`${hospitalDetailBasePath}/${doctor.hospitalId}`}>View hospital contact &amp; details</Link>
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <CardTitle className="text-base">Availability &amp; Appointment Slots</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">{isBookable ? 'Real available slots from the scheduling system. Select a slot during booking.' : 'Online booking slots are not available for this listing.'}</p>
              </div>
              {isBookable && (
                <div className="flex flex-wrap gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="slot-date" className="text-xs">Date</Label>
                    <Input id="slot-date" type="date" min={new Date().toISOString().split('T')[0]} value={slotDate} onChange={(e) => setSlotDate(e.target.value)} className="w-44" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Mode</Label>
                    <Select value={slotMode} onValueChange={(v) => setSlotMode(v as ConsultationMode | 'ALL')}>
                      <SelectTrigger className="w-44" aria-label="Slot mode"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">All modes</SelectItem>
                        <SelectItem value="IN_PERSON">In-Person</SelectItem>
                        <SelectItem value="TELEHEALTH">Telehealth</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {!isBookable ? (
                <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                  {isDirectoryOnly
                    ? 'This doctor is not registered for MediBridge live slot booking. No real-time slots are shown. You can still submit an appointment request; it will be marked Pending Hospital Confirmation until the hospital/provider confirms.'
                    : 'This clinician has no real configured MediBridge live slots right now. You can still submit an appointment request for confirmation.'}
                </p>
              ) : slotsLoading ? (
                <p className="text-sm text-muted-foreground">Loading available slots...</p>
              ) : slotsError ? (
                <p className="text-sm text-red-600">{slotsError}</p>
              ) : slots.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">No open slots returned for this date/mode. Try another date or consultation mode.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                  {slots.map((slot) => (
                    <div key={slot.slotId} className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium ${slot.available ? 'border-teal-200 bg-teal-50 text-navy-900' : 'border-border bg-muted text-muted-foreground opacity-60'}`}>
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{slot.startTime}</span>
                      <span className="text-[10px] text-muted-foreground">{slot.mode === 'TELEHEALTH' ? 'Video' : 'In-person'}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
                {isBookable ? (
                  <Button variant="secondary" asChild><Link to={bookingPath || `/login?redirect=/patient/appointments/book/${doctor.id}`}><Calendar className="h-4 w-4" aria-hidden="true" />Book Appointment</Link></Button>
                ) : (
                  <Button variant="secondary" asChild><Link to={bookingPath || `/login?redirect=/patient/appointments/book/${doctor.id}`}><Calendar className="h-4 w-4" aria-hidden="true" />Request Appointment</Link></Button>
                )}
                <p className="text-xs text-muted-foreground">{isBookable ? 'Select a slot during booking to confirm your appointment request.' : 'This sends an appointment request (Pending Hospital Confirmation). It is not auto-confirmed.'}</p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </ServiceState>
  );
}

