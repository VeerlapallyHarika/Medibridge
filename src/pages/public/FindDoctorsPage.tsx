import { PageHeader } from '@/components/common/PageHeader';
import { DoctorsDirectoryView } from '@/features/discovery/DoctorsDirectoryView';

export function FindDoctorsPage() {
  return (
    <div className="container py-10">
      <PageHeader
        title="Find Verified Doctors"
        description="Explore licensed physicians across specialties for in-person or telehealth consultations."
      />
      <DoctorsDirectoryView detailBasePath="/doctors" />
    </div>
  );
}
