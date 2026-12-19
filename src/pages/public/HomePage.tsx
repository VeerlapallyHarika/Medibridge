import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Building2,
  CalendarCheck2,
  CheckCircle2,
  FileSearch,
  Lock,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';

const FAQ_ITEMS = [
  {
    q: 'Does MediBridge AI provide a confirmed medical diagnosis?',
    a: 'No. MediBridge AI is an explainable healthcare navigation and informational assistant. Its symptom assessments and report explanations highlight clinical context, uncertainty warnings, and recommended next steps so you can have more informed consultations with licensed doctors.',
  },
  {
    q: 'How are doctors and hospitals verified on MediBridge AI?',
    a: 'Every clinician submits their medical license number, licensing authority, and specialty credentials during registration. Hospital administrators and platform compliance reviewers verify accreditation and license standing before profiles appear in patient discovery.',
  },
  {
    q: 'Who can view my uploaded medical reports and health profile?',
    a: 'Access is strictly role-based and consent-driven. Your uploaded PDF reports and health profile remain private unless you attach a report to a booked appointment or authorize a treating clinician within your care workflow.',
  },
  {
    q: 'What happens if the Symptom Assistant detects emergency warning signs?',
    a: 'If your symptom description or red-flag screening indicates potentially urgent or life-threatening symptoms, MediBridge AI immediately surfaces an emergency guidance alert advising you to contact emergency medical services rather than waiting for an outpatient booking.',
  },
  {
    q: 'How does the Medical Report Analyzer handle unclear or illegible PDFs?',
    a: 'When lab units, reference ranges, or scanned text cannot be extracted with high certainty, the analyzer explicitly surfaces unclear-data warnings instead of guessing values.',
  },
];

export function HomePage() {
  return (
    <div>
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-border bg-white">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-full bg-subtle-surface opacity-70"
          aria-hidden="true"
        />
        <div className="container relative py-16 lg:py-24">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-7">
              <Badge variant="secondary" className="px-3 py-1 text-xs">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Explainable AI Healthcare Navigation
              </Badge>
              <h1 className="text-4xl font-bold tracking-tight text-navy-900 sm:text-5xl lg:text-[3.25rem] lg:leading-[1.12]">
                Your Health Journey, Connected.
              </h1>
              <p className="max-w-2xl text-lg leading-relaxed text-navy-700">
                MediBridge AI connects patients, verified doctors, and accredited hospitals in one
                secure clinical platform. Understand symptoms with transparent AI reasoning, decode
                medical reports, and book care with confidence.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <Button variant="secondary" size="lg" asChild>
                  <Link to="/register/patient">
                    Get Started
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </Button>
                <Button variant="outline" size="lg" asChild>
                  <Link to="/hospitals">Explore Healthcare</Link>
                </Button>
              </div>

              <div className="grid gap-3 pt-4 sm:grid-cols-3">
                {[
                  'Explainable AI triage, never black-box guesses',
                  'Role-based clinical access & audit trails',
                  'Verified doctors & hospital networks',
                ].map((point) => (
                  <div key={point} className="flex items-start gap-2 text-xs text-navy-700">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" aria-hidden="true" />
                    <span>{point}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Structured Clinical Architecture Preview Card (No fake metrics) */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-navy-100 bg-white p-6 shadow-elevated">
                <div className="mb-5 flex items-center justify-between border-b border-border pb-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
                      Connected Care Architecture
                    </p>
                    <h2 className="mt-0.5 text-base font-semibold text-navy-900">
                      Four Integrated Portals
                    </h2>
                  </div>
                  <ShieldCheck className="h-6 w-6 text-teal-600" aria-hidden="true" />
                </div>
                <div className="space-y-3">
                  {[
                    {
                      title: 'Patient Care Portal',
                      desc: 'Guided symptom navigation, PDF report analysis, and verified appointment booking.',
                      to: '/register/patient',
                      cta: 'Patient Sign Up',
                    },
                    {
                      title: 'Clinician Workspace',
                      desc: 'Availability scheduling, request review, authorized patient records, and consultation notes.',
                      to: '/register/doctor',
                      cta: 'Doctor Onboarding',
                    },
                    {
                      title: 'Hospital Operations',
                      desc: 'Department directory, affiliated clinician management, and facility scheduling.',
                      to: '/hospitals',
                      cta: 'View Hospitals',
                    },
                    {
                      title: 'Governance & Audit',
                      desc: 'Credential verification, permission controls, security logs, and AI activity oversight.',
                      to: '/ai-features',
                      cta: 'Explore AI Safety',
                    },
                  ].map((item) => (
                    <div
                      key={item.title}
                      className="flex items-center justify-between gap-4 rounded-xl border border-border/80 bg-muted/30 p-3.5"
                    >
                      <div>
                        <p className="text-sm font-semibold text-navy-900">{item.title}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{item.desc}</p>
                      </div>
                      <Link
                        to={item.to}
                        className="shrink-0 text-xs font-semibold text-teal-700 hover:underline"
                      >
                        {item.cta}
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* AI-Powered Healthcare Navigation Overview */}
      <section className="py-16 lg:py-20">
        <div className="container">
          <div className="mx-auto max-w-2xl text-center">
            <Badge variant="outline" className="mb-3">
              Explainable Healthcare Navigation
            </Badge>
            <h2 className="text-3xl font-bold text-navy-900">
              Clarity before every clinical conversation
            </h2>
            <p className="mt-3 text-base text-muted-foreground">
              Navigating symptoms, laboratory PDFs, and specialist availability shouldn&apos;t feel
              fragmented. MediBridge AI brings transparent guidance and care coordination together.
            </p>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            <Card>
              <CardHeader>
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <Activity className="h-5 w-5" aria-hidden="true" />
                </div>
                <CardTitle>Structured Symptom Guidance</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-muted-foreground">
                Captures symptom duration, severity, personal context, and emergency red-flag
                screening—returning explainable reasoning factors and appropriate care pathways.
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-navy-50 text-navy-700">
                  <FileSearch className="h-5 w-5" aria-hidden="true" />
                </div>
                <CardTitle>Transparent Report Analysis</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-muted-foreground">
                Upload laboratory PDFs to review extracted biomarkers, units, reference ranges,
                plain-language summaries, and explicit unclear-data warnings.
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <CalendarCheck2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <CardTitle>Direct Provider Matching</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-muted-foreground">
                Move seamlessly from guidance to booking in-person or telehealth appointments with
                verified clinicians across accredited hospitals.
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Symptom Assistant & Medical Report Analyzer Feature Sections */}
      <section className="border-y border-border bg-white py-16 lg:py-20">
        <div className="container space-y-16">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div className="space-y-4">
              <Badge variant="secondary">AI Symptom Assistant</Badge>
              <h2 className="text-3xl font-bold text-navy-900">
                Guided triage with built-in emergency screening
              </h2>
              <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
                Unlike generic symptom checkers, MediBridge AI guides you through symptom onset,
                severity, medications, and red-flag checks—clearly explaining why specific
                specialties or urgency levels are suggested.
              </p>
              <ul className="space-y-2.5 text-sm text-navy-800">
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-600" aria-hidden="true" />
                  Immediate screening for chest pain, breathing distress, and neurological flags
                </li>
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-600" aria-hidden="true" />
                  Supporting &amp; cautionary reasoning factors shown in plain language
                </li>
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-600" aria-hidden="true" />
                  Persistent clinical disclaimer: informational navigation, never a diagnosis
                </li>
              </ul>
              <div className="pt-2">
                <Button variant="outline" asChild>
                  <Link to="/ai-features">Explore Symptom Assistant</Link>
                </Button>
              </div>
            </div>

            <Card className="border-navy-100 bg-muted/20">
              <CardHeader>
                <CardTitle className="text-base">Explainable Output Structure</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="rounded-lg border border-border bg-white p-3.5">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">
                    Step 1 &middot; Context &amp; Red Flags
                  </p>
                  <p className="mt-1 text-navy-800">
                    Structured capture of duration, severity, chronic conditions, and emergency
                    screening checkboxes.
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-white p-3.5">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">
                    Step 2 &middot; Reasoning Transparency
                  </p>
                  <p className="mt-1 text-navy-800">
                    Itemized supporting and cautionary factors showing how urgency guidance was
                    derived.
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-white p-3.5">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">
                    Step 3 &middot; Actionable Next Steps
                  </p>
                  <p className="mt-1 text-navy-800">
                    Recommended medical specialties, preparation questions for your doctor, and
                    direct booking links.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid items-center gap-10 lg:grid-cols-2">
            <Card className="order-2 border-navy-100 bg-muted/20 lg:order-1">
              <CardHeader>
                <CardTitle className="text-base">Structured Report Extraction Pipeline</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="rounded-lg border border-border bg-white p-3.5">
                  <p className="font-semibold text-navy-900">Validated PDF Ingestion</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Drag-and-drop PDF upload with MIME validation, progress tracking, and secure
                    transmission.
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-white p-3.5">
                  <p className="font-semibold text-navy-900">
                    Values, Units &amp; Reference Ranges
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Displays each extracted parameter alongside its unit, lab reference range, and
                    status flag.
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-white p-3.5">
                  <p className="font-semibold text-navy-900">
                    Unclear-Data Warnings &amp; Summary Export
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Flags illegible or incomplete sections explicitly and lets you download a
                    structured summary for your appointment.
                  </p>
                </div>
              </CardContent>
            </Card>

            <div className="order-1 space-y-4 lg:order-2">
              <Badge variant="secondary">Medical Report Analyzer</Badge>
              <h2 className="text-3xl font-bold text-navy-900">
                Turn complex lab PDFs into clear preparation
              </h2>
              <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
                Upload diagnostic reports in PDF format and review structured parameters, plain-English
                explanations, and questions to ask your physician—without hiding uncertainty when
                source text is unclear.
              </p>
              <div className="pt-2">
                <Button variant="outline" asChild>
                  <Link to="/register/patient">Upload Reports in Patient Portal</Link>
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Hospital & Doctor Discovery + Appointment Booking Workflow */}
      <section className="py-16 lg:py-20">
        <div className="container">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="flex flex-col justify-between">
              <CardHeader>
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-navy-50 text-navy-700">
                  <Building2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <CardTitle className="text-xl">Hospital &amp; Doctor Discovery</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Search accredited hospitals and licensed physicians by specialty, city, emergency
                  capabilities, and telehealth support. Review verified credentials before booking.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button variant="default" size="sm" asChild>
                    <Link to="/hospitals">Find Hospitals</Link>
                  </Button>
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/doctors">Find Doctors</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card className="flex flex-col justify-between">
              <CardHeader>
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <Stethoscope className="h-5 w-5" aria-hidden="true" />
                </div>
                <CardTitle className="text-xl">Streamlined Appointment Workflow</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Choose in-person or telehealth visits, select verified clinician time slots,
                  attach relevant medical reports, and track confirmations and consultation notes in
                  one place.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button variant="secondary" size="sm" asChild>
                    <Link to="/how-it-works">See Booking Workflow</Link>
                  </Button>
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/register/doctor">Clinician Onboarding</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Security & Privacy Section */}
      <section className="bg-clinical-gradient py-16 text-white lg:py-20">
        <div className="container">
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-5">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-teal-200">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Security &amp; Clinical Governance
              </div>
              <h2 className="text-3xl font-bold text-white">
                Built for sensitive health workflows from day one
              </h2>
              <p className="text-sm leading-relaxed text-navy-100">
                Every portal enforces strict role-based access control, credential verification for
                providers, and auditable clinical data access.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
              {[
                {
                  icon: ShieldCheck,
                  title: 'Role-Based Access Control',
                  desc: 'Dedicated permissions for Patients, Doctors, Hospital Admins, and Platform Admins.',
                },
                {
                  icon: UserCheck,
                  title: 'Verified Provider Registry',
                  desc: 'Medical licenses and hospital accreditations undergo administrative review before activation.',
                },
                {
                  icon: Lock,
                  title: 'Consent-Bound Patient Details',
                  desc: 'Doctors only access patient profiles and shared reports authorized through active care.',
                },
                {
                  icon: Activity,
                  title: 'Audit & AI Activity Oversight',
                  desc: 'Security audit logs and AI safety telemetry ensure continuous operational accountability.',
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-xl border border-white/15 bg-white/10 p-5 backdrop-blur-xs"
                  >
                    <Icon className="mb-2.5 h-5 w-5 text-teal-300" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-navy-100">{item.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* How MediBridge Works */}
      <section className="border-b border-border bg-white py-16 lg:py-20">
        <div className="container">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold text-navy-900">How MediBridge AI Works</h2>
            <p className="mt-3 text-sm text-muted-foreground sm:text-base">
              Four structured steps connecting patients and care teams without friction.
            </p>
          </div>
          <div className="mt-12 grid gap-6 md:grid-cols-4">
            {[
              {
                step: '01',
                title: 'Create Your Profile',
                desc: 'Register securely as a patient or clinician and complete your health or credential profile.',
              },
              {
                step: '02',
                title: 'Navigate with AI',
                desc: 'Use the Symptom Assistant or Medical Report Analyzer for explainable guidance and questions.',
              },
              {
                step: '03',
                title: 'Select Verified Care',
                desc: 'Filter accredited hospitals and verified specialists by location, specialty, and visit mode.',
              },
              {
                step: '04',
                title: 'Consult & Follow Up',
                desc: 'Confirm appointments, share authorized reports, and review structured consultation notes.',
              },
            ].map((item) => (
              <div key={item.step} className="rounded-xl border border-border bg-background p-5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-navy-900 text-xs font-bold text-white">
                  {item.step}
                </span>
                <h3 className="mt-4 text-base font-semibold text-navy-900">{item.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section className="py-16 lg:py-20">
        <div className="container max-w-3xl">
          <div className="mb-8 text-center">
            <h2 className="text-3xl font-bold text-navy-900">Frequently Asked Questions</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Key details about clinical safety, verification, and data privacy.
            </p>
          </div>
          <Card>
            <CardContent className="p-6">
              <Accordion type="single" collapsible className="w-full">
                {FAQ_ITEMS.map((item, idx) => (
                  <AccordionItem key={item.q} value={`faq-${idx}`}>
                    <AccordionTrigger>{item.q}</AccordionTrigger>
                    <AccordionContent>{item.a}</AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}
