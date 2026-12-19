import { Link } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';

export function TermsPage() {
  return (
    <div className="container max-w-4xl py-12 space-y-8">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
          Legal &amp; Governance
        </p>
        <h1 className="text-3xl font-bold text-navy-900">Terms of Service</h1>
        <p className="text-sm text-muted-foreground">Effective Date: December 2026</p>
      </div>

      <Card>
        <CardContent className="space-y-6 p-6 text-sm leading-relaxed text-navy-800 sm:p-8">
          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-navy-900">1. Informational &amp; Navigation Scope</h2>
            <p>
              MediBridge AI provides AI-assisted symptom navigation, structured medical report
              explanations, and appointment scheduling tools. MediBridge AI does not practice
              medicine and does not output confirmed medical diagnoses or prescriptions.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-navy-900">2. Emergency Situations</h2>
            <p>
              Do not rely on MediBridge AI for acute life-threatening emergencies. If you
              experience severe chest pain, difficulty breathing, sudden neurological deficits, or
              any emergency condition, contact emergency services immediately.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-navy-900">3. Clinician &amp; Hospital Verification</h2>
            <p>
              Doctors and hospitals registering on MediBridge AI represent that all license
              numbers, qualifications, and accreditation documents are accurate and current.
              Accounts remain subject to platform verification and audit review.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-navy-900">4. Acceptable Use</h2>
            <p>
              Users agree not to attempt unauthorized access across roles, bypass authentication,
              or upload malicious files. See also our{' '}
              <Link to="/privacy-policy" className="text-teal-700 hover:underline">
                Privacy Policy
              </Link>
              .
            </p>
          </section>
        </CardContent>
      </Card>
    </div>
  );
}
