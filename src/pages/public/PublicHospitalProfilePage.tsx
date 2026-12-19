import { useParams } from 'react-router-dom';
import { PageHeader } from '@/components/common/PageHeader';
import { HospitalProfileView } from '@/features/discovery/HospitalProfileView';

export function PublicHospitalProfilePage() {
  const { hospitalId = '' } = useParams();

  return (
    <div className="container py-10">
      <PageHeader
        title="Hospital Profile"
        breadcrumbs={[
          { label: 'Find Hospitals', href: '/hospitals' },
          { label: 'Hospital Details' },
        ]}
      />
      <HospitalProfileView hospitalId={hospitalId} doctorDetailBasePath="/doctors" />
    </div>
  );
}
