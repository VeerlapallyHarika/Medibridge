import { Link } from 'react-router-dom';
import { Building2, HeartHandshake, ShieldCheck, Stethoscope } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function AboutPage() {
  return (
    <div className="container py-14 space-y-14">
      <section className="mx-auto max-w-3xl text-center space-y-4">
        <Badge variant="secondary">About MediBridge AI</Badge>
        <h1 className="text-3xl font-bold text-navy-900 sm:text-4xl">
          Bridging clinical clarity, verified care, and patient trust
        </h1>
        <p className="text-base leading-relaxed text-muted-foreground">
          MediBridge AI is designed to eliminate fragmented healthcare navigation. By uniting
          explainable AI guidance, verified clinician networks, and hospital operations under one
          secure architecture, patients arrive at every consultation informed and prepared.
        </p>
      </section>

      <section className="grid gap-6 md:grid-cols-3">
        <Card>
          <CardHeader>
            <HeartHandshake className="mb-2 h-6 w-6 text-teal-600" aria-hidden="true" />
            <CardTitle>Patient-Centered Explainability</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-muted-foreground">
            Patients deserve to understand why an assessment recommends urgent vs. routine care,
            and where diagnostic data may be incomplete or unclear.
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <Stethoscope className="mb-2 h-6 w-6 text-navy-700" aria-hidden="true" />
            <CardTitle>Clinician Empowerment</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-muted-foreground">
            Verified doctors receive structured symptom summaries, authorized patient health
            profiles, and dedicated consultation note workflows.
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <Building2 className="mb-2 h-6 w-6 text-teal-600" aria-hidden="true" />
            <CardTitle>Hospital &amp; Platform Governance</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-muted-foreground">
            Hospital administrators and platform compliance reviewers maintain verified directories,
            department schedules, and complete security audit trails.
          </CardContent>
        </Card>
      </section>

      <section className="rounded-2xl border border-border bg-white p-8 shadow-soft">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="max-w-2xl space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-700">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Clinical Integrity Standard
            </div>
            <h2 className="text-2xl font-bold text-navy-900">
              Assistive intelligence, always anchored by licensed clinicians
            </h2>
            <p className="text-sm text-muted-foreground">
              MediBridge AI never claims to replace physicians. Every AI feature includes clear
              boundaries, emergency screening, and direct paths to verified human care.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" asChild>
              <Link to="/register/patient">Get Started</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/contact">Contact Team</Link>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
