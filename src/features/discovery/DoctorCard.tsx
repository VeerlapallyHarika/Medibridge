import { Link } from 'react-router-dom';
import { Building2, Calendar, Clock, Globe, MapPin, Phone, ShieldCheck, Video } from 'lucide-react';
import type { Doctor } from '@/types/healthcare';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { formatDateTime, getInitials } from '@/lib/utils';

interface DoctorCardProps {
  doctor: Doctor;
  detailHref: string;
  bookingHref?: string;
}

function valueOrNA(value?: string | null) {
  return value && value.trim() ? value : 'Not available';
}

function formatExperience(yearsOfExperience?: number | null, experienceText?: string | null) {
  const text = experienceText?.trim();
  if (text) return text;
  if (typeof yearsOfExperience === 'number' && Number.isFinite(yearsOfExperience) && yearsOfExperience > 0) {
    return `${yearsOfExperience} yrs experience`;
  }
  return 'Experience not available';
}

export function DoctorCard({ doctor, detailHref, bookingHref }: DoctorCardProps) {
  const isBookable = Boolean(doctor.bookableOnMediBridge && doctor.registeredOnMediBridge);
  const isDirectoryOnly = doctor.registeredOnMediBridge === false || doctor.listingType === 'DIRECTORY';
  const name = valueOrNA(doctor.fullName);

  return (
    <Card className="overflow-hidden transition-shadow hover:shadow-card">
      <CardContent className="p-0">
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-clinical-gradient text-sm font-bold text-white shadow-soft">
            {getInitials(name === 'Not available' ? 'Doctor' : name)}
          </div>

          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <Link
                  to={detailHref}
                  className="text-base font-semibold text-navy-900 hover:text-teal-700 hover:underline"
                >
                  {name}
                </Link>
                <p className="text-sm font-medium text-teal-700">{valueOrNA(doctor.specialty)}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {valueOrNA(doctor.qualifications)} &middot; {formatExperience(doctor.yearsOfExperience, doctor.experienceText)}
                </p>
                {doctor.designation && <p className="mt-0.5 text-xs text-muted-foreground">{doctor.designation}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge variant={isDirectoryOnly ? 'muted' : 'info'}>
                  {isDirectoryOnly ? 'Directory Listing' : 'Registered on MediBridge'}
                </Badge>
                {!isDirectoryOnly && <StatusBadge status={doctor.verificationStatus} />}
                {isDirectoryOnly && <Badge variant="outline">Source-listed</Badge>}
              </div>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                {valueOrNA(doctor.hospitalName)}
              </span>
              {doctor.city && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  {doctor.city}
                </span>
              )}
              {doctor.nextAvailableSlot && isBookable && (
                <span className="inline-flex items-center gap-1.5 text-teal-700">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  Next: {formatDateTime(doctor.nextAvailableSlot)}
                </span>
              )}
            </div>

            {isDirectoryOnly && (
              <div className="rounded-lg border border-border bg-slate-50/80 p-3 text-xs text-muted-foreground">
                <p className="font-medium text-navy-900">Directory listing (not a MediBridge-registered doctor)</p>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                  <span className="inline-flex items-center gap-1.5"><Phone className="h-3.5 w-3.5" />{valueOrNA(doctor.publicContactPhone)}</span>
                  <span className="inline-flex items-center gap-1.5"><Globe className="h-3.5 w-3.5" />{doctor.publicContactWebsite ? <a href={doctor.publicContactWebsite} target="_blank" rel="noreferrer" className="text-teal-700 hover:underline">{doctor.publicContactWebsite}</a> : valueOrNA(doctor.publicContactEmail)}</span>
                </div>
                {doctor.publishedConsultationWindow && <p className="mt-1"><span className="font-medium text-navy-900">Published consultation window (source-listed, confirm with hospital):</span> {doctor.publishedConsultationWindow}</p>}
                <p className="mt-1">MediBridge registration: No. Credential verified by MediBridge: No. Live MediBridge availability: No.</p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {(doctor.consultationModes ?? []).map((mode) => (
                <Badge key={mode} variant="outline" className="text-[11px]">
                  {mode === 'TELEHEALTH' && <Video className="h-3 w-3 text-teal-600" aria-hidden="true" />}
                  {mode === 'IN_PERSON' ? 'In-Person' : 'Telehealth'}
                </Badge>
              ))}
              {doctor.acceptingNewPatients && isBookable ? (
                <Badge variant="success" className="text-[11px]">Accepting MediBridge Bookings</Badge>
              ) : (
                <Badge variant="muted" className="text-[11px]">
                  {isDirectoryOnly ? 'Contact provider directly' : 'Not accepting online bookings'}
                </Badge>
              )}
              {doctor.sourceUrl && (
                <a href={doctor.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] text-teal-700 underline-offset-2 hover:underline">
                  <ShieldCheck className="h-3 w-3" /> Official source
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border bg-slate-50/70 px-5 py-3">
          <p className="text-xs text-muted-foreground">
            {doctor.consultationFee ? `Fee: ${doctor.currency || 'USD'} ${doctor.consultationFee}` : 'Fee: Not available'}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link to={detailHref}>View Profile</Link>
            </Button>
            {bookingHref && isBookable && (
              <Button variant="secondary" size="sm" asChild>
                <Link to={bookingHref}>
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  Book Appointment
                </Link>
              </Button>
            )}
            {bookingHref && !isBookable && (
              <Button variant="secondary" size="sm" asChild>
                <Link to={bookingHref}>
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  Request Appointment
                </Link>
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
