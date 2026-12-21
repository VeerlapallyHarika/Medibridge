import { Link } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';

export function PrivacyPolicyPage() {
  return (
    <div className="container max-w-4xl py-12 space-y-8">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
          Legal &amp; Governance
        </p>
        <h1 className="text-3xl font-bold text-navy-900">Privacy Policy</h1>
        <p className="text-sm text-muted-foreground">Effective Date: December 2026</p>
      </div>

      <Card>
        <CardContent className="space-y-6 p-6 text-sm leading-relaxed text-navy-800 sm:p-8">
          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-navy-900">1. Information We Collect</h2>
            <p>
              MediBridge AI collects account registration details, optional patient health profiles
              (allergies, medications, chronic conditions, emergency contacts), uploaded medical
              reports, health assistant conversations and symptom details, and clinician credential verification records
              solely to provide healthcare navigation and appointment coordination.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-navy-900">2. Role-Based Access &amp; Consent</h2>
            <p>
              Health records and uploaded PDFs are isolated by user identity and role-based access
              controls. Clinicians may only inspect patient clinical details and shared reports
              when authorized through an active appointment or explicit patient consent.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-navy-900">3. Explainable AI Processing</h2>
            <p>
              Symptom inputs and medical report PDFs submitted to MediBridge AI are processed to
              generate non-diagnostic explanations, urgency screening, and structured summaries.
              Platform administrators monitor anonymized AI safety telemetry and audit logs for
              compliance and reliability.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-navy-900">4. Security &amp; Retention</h2>
            <p>
              All authenticated API communications require bearer tokens over encrypted transport.
              Patients may manage sharing preferences or request record removal from Account
              Settings. For privacy questions, please{' '}
              <Link to="/contact" className="text-teal-700 hover:underline">
                contact our Privacy Office
              </Link>
              .
            </p>
          </section>
        </CardContent>
      </Card>
    </div>
  );
}
