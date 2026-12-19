import { useParams } from 'react-router-dom';
import { PageHeader } from '@/components/common/PageHeader';
import { DoctorProfileView } from '@/features/discovery/DoctorProfileView';

export function PatientDoctorProfilePage() {
  const { doctorId = '' } = useParams();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Doctor Profile"
        breadcrumbs={[
          { label: 'Find Hospitals & Doctors', href: '/patient/hospitals?tab=doctors' },
          { label: 'Clinician Profile' },
        ]}
      />
      <DoctorProfileView
        doctorId={doctorId}
        hospitalDetailBasePath="/patient/hospitals"
        bookingPath={`/patient/appointments/book/${doctorId}`}
      />
    </div>
  );
}
