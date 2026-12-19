import { PageHeader } from '@/components/common/PageHeader';
import { HospitalsDirectoryView } from '@/features/discovery/HospitalsDirectoryView';

export function FindHospitalsPage() {
  return (
    <div className="container py-10">
      <PageHeader
        title="Find Accredited Hospitals"
        description="Search verified hospitals, specialty clinics, and diagnostic centers by location, specialty, and emergency availability."
      />
      <HospitalsDirectoryView detailBasePath="/hospitals" />
    </div>
  );
}
