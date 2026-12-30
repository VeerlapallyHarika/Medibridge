import { useSearchParams } from 'react-router-dom';
import { Building2, Stethoscope } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { HospitalsDirectoryView } from '@/features/discovery/HospitalsDirectoryView';
import { DoctorsDirectoryView } from '@/features/discovery/DoctorsDirectoryView';

export function PatientHospitalsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTab = tabParam === 'doctors' ? 'doctors' : 'hospitals';

  const handleTabChange = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value === 'doctors') {
      next.set('tab', 'doctors');
    } else {
      next.delete('tab');
    }
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', href: '/patient/dashboard' },
          { label: 'Find Hospitals & Doctors' },
        ]}
        title="Find Hospitals & Doctors"
        description="Search verified hospitals and clinicians in one place. Browse by facility or find a doctor by name, specialty, or location."
      />

      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-5">
        <TabsList className="grid w-full max-w-sm grid-cols-2 rounded-xl bg-slate-100 p-1">
          <TabsTrigger
            value="hospitals"
            className="gap-2 rounded-lg data-[state=active]:bg-white data-[state=active]:text-teal-800 data-[state=active]:shadow-soft"
          >
            <Building2 className="h-4 w-4" aria-hidden="true" />
            Hospitals
          </TabsTrigger>
          <TabsTrigger
            value="doctors"
            className="gap-2 rounded-lg data-[state=active]:bg-white data-[state=active]:text-teal-800 data-[state=active]:shadow-soft"
          >
            <Stethoscope className="h-4 w-4" aria-hidden="true" />
            Doctors
          </TabsTrigger>
        </TabsList>

        <TabsContent value="hospitals" className="mt-0 space-y-0">
          <HospitalsDirectoryView detailBasePath="/patient/hospitals" />
        </TabsContent>

        <TabsContent value="doctors" className="mt-0 space-y-0">
          <DoctorsDirectoryView
            detailBasePath="/patient/doctors"
            bookingBasePath="/patient/appointments/book"
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
