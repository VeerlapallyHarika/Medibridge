import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileSearch,
  ShieldCheck,
} from 'lucide-react';
import { MedicalDisclaimerBanner } from '@/components/common/MedicalDisclaimerBanner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function AiFeaturesPage() {
  return (
    <div className="container py-14 space-y-12">
      <div className="mx-auto max-w-3xl text-center space-y-3">
        <Badge variant="secondary">Explainable Clinical AI</Badge>
        <h1 className="text-3xl font-bold text-navy-900 sm:text-4xl">
          AI built for transparency, safety, and human oversight
        </h1>
        <p className="text-base text-muted-foreground">
          MediBridge AI pairs its main Health Assistant with structured medical report analysis—while
          enforcing strict non-diagnostic guardrails and platform-level AI activity monitoring.
        </p>
      </div>

      <MedicalDisclaimerBanner />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
              <Activity className="h-5 w-5" aria-hidden="true" />
            </div>
            <CardTitle className="text-xl">Health Assistant</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-muted-foreground">
            <p>
              One patient-facing assistant combining symptom analysis, general healthcare education,
              and emergency screening—without presenting probabilistic guesses as diagnoses.
            </p>
            <ul className="space-y-2 text-navy-800">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" aria-hidden="true" />
                <span>Structured symptom context before assessment, with missing details requested</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" aria-hidden="true" />
                <span>Deterministic red-flag escalation before any AI processing</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" aria-hidden="true" />
                <span>Explainable education and tailored questions for your clinician</span>
              </li>
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-navy-50 text-navy-700">
              <FileSearch className="h-5 w-5" aria-hidden="true" />
            </div>
            <CardTitle className="text-xl">Medical Report Analyzer</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-muted-foreground">
            <p>
              Extracts structured parameters from uploaded laboratory PDFs so patients can review
              units, reference intervals, and areas needing clinician discussion.
            </p>
            <ul className="space-y-2 text-navy-800">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" aria-hidden="true" />
                <span>Drag-and-drop PDF validation with upload progress tracking</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" aria-hidden="true" />
                <span>Tabular view of biomarker values, units, and reference ranges</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" aria-hidden="true" />
                <span>Explicit unclear-data warnings and downloadable structured summaries</span>
              </li>
            </ul>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <Card>
          <CardHeader>
            <Eye className="mb-2 h-5 w-5 text-teal-600" aria-hidden="true" />
            <CardTitle className="text-base">Explainability First</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Every output lists the exact factors and uncertainty notes behind urgency levels or
            highlighted laboratory parameters.
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <AlertTriangle className="mb-2 h-5 w-5 text-amber-600" aria-hidden="true" />
            <CardTitle className="text-base">Explicit Uncertainty</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            When source PDFs are low-resolution or context is incomplete, MediBridge AI flags
            unclear data rather than fabricating missing figures.
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <ShieldCheck className="mb-2 h-5 w-5 text-navy-700" aria-hidden="true" />
            <CardTitle className="text-base">AI Safety Monitoring</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Platform administrators monitor AI session telemetry, emergency triggers, and disclaimer
            compliance across every release.
          </CardContent>
        </Card>
      </div>

      <div className="flex justify-center gap-3">
        <Button variant="secondary" size="lg" asChild>
          <Link to="/register/patient">Access AI Tools in Patient Portal</Link>
        </Button>
      </div>
    </div>
  );
}
