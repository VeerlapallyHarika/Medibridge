import { useParams } from 'react-router-dom';
import { PageHeader } from '@/components/common/PageHeader';
import { HospitalProfileView } from '@/features/discovery/HospitalProfileView';

export function PatientHospitalProfilePage() {
  const { hospitalId = '' } = useParams();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hospital Profile"
        breadcrumbs={[
          { label: 'Find Hospitals & Doctors', href: '/patient/hospitals' },
          { label: 'Hospital Details' },
        ]}
      />
      <HospitalProfileView
        hospitalId={hospitalId}
        doctorDetailBasePath="/patient/doctors"
        bookingBasePath="/patient/appointments/book"
      />
    </div>
  );
}
