import { PageHeader } from '@/components/common/PageHeader';
import { DoctorsDirectoryView } from '@/features/discovery/DoctorsDirectoryView';

export function PatientDoctorsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Find Doctors"
        description="Browse verified physicians and book in-person or telehealth appointments."
      />
      <DoctorsDirectoryView
        detailBasePath="/patient/doctors"
        bookingBasePath="/patient/appointments/book"
      />
    </div>
  );
}
