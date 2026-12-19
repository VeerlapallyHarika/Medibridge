import { Link } from 'react-router-dom';
import {
  Activity,
  CalendarCheck2,
  ClipboardCheck,
  FileText,
  Search,
  UserPlus,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const STEPS = [
  {
    icon: UserPlus,
    phase: 'Step 1',
    title: 'Register & Set Up Your Health Profile',
    description:
      'Patients create an account and optionally record allergies, medications, chronic conditions, and emergency contacts to contextualize future guidance.',
  },
  {
    icon: Activity,
    phase: 'Step 2',
    title: 'Run Guided Symptom Assessment',
    description:
      'Describe symptoms, duration, and severity while completing built-in emergency red-flag screening. Review explainable reasoning factors and urgency guidance.',
  },
  {
    icon: FileText,
    phase: 'Step 3',
    title: 'Analyze Medical Report PDFs',
    description:
      'Upload lab or diagnostic PDFs to inspect extracted values, units, reference ranges, plain-language explanations, and unclear-data alerts.',
  },
  {
    icon: Search,
    phase: 'Step 4',
    title: 'Discover Verified Hospitals & Doctors',
    description:
      'Browse accredited hospitals and licensed clinicians filtered by specialty, city, consultation mode (in-person or telehealth), and availability.',
  },
  {
    icon: CalendarCheck2,
    phase: 'Step 5',
    title: 'Book & Authorize Care',
    description:
      'Select an available slot, attach relevant reports for your visit, and receive confirmation updates directly in your patient portal.',
  },
  {
    icon: ClipboardCheck,
    phase: 'Step 6',
    title: 'Consult & Follow Through',
    description:
      'Clinicians review authorized patient context, record structured consultation notes, and coordinate recommended follow-ups.',
  },
];

export function HowItWorksPage() {
  return (
    <div className="container py-14 space-y-12">
      <div className="mx-auto max-w-2xl text-center space-y-3">
        <Badge variant="secondary">Care Navigation Workflow</Badge>
        <h1 className="text-3xl font-bold text-navy-900 sm:text-4xl">How MediBridge AI Works</h1>
        <p className="text-base text-muted-foreground">
          A transparent, end-to-end journey connecting explainable patient preparation with verified
          clinical care.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {STEPS.map((item) => {
          const Icon = item.icon;
          return (
            <Card key={item.phase} className="flex flex-col justify-between">
              <CardHeader>
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <Badge variant="outline">{item.phase}</Badge>
                </div>
                <CardTitle className="text-lg">{item.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed text-muted-foreground">{item.description}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        <Button variant="secondary" size="lg" asChild>
          <Link to="/register/patient">Start as a Patient</Link>
        </Button>
        <Button variant="outline" size="lg" asChild>
          <Link to="/register/doctor">Apply as a Clinician</Link>
        </Button>
      </div>
    </div>
  );
}
