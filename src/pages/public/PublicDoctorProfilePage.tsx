import { useParams } from 'react-router-dom';
import { PageHeader } from '@/components/common/PageHeader';
import { DoctorProfileView } from '@/features/discovery/DoctorProfileView';

export function PublicDoctorProfilePage() {
  const { doctorId = '' } = useParams();

  return (
    <div className="container py-10">
      <PageHeader
        title="Doctor Profile"
        breadcrumbs={[
          { label: 'Find Doctors', href: '/doctors' },
          { label: 'Clinician Details' },
        ]}
      />
      <DoctorProfileView doctorId={doctorId} hospitalDetailBasePath="/hospitals" />
    </div>
  );
}
