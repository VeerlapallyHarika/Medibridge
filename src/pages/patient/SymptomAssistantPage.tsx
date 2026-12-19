import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarPlus,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { patientService } from '@/services/api/patientService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { SymptomAssessmentResult, SymptomSeverity } from '@/types/ai';
import type { ApiError } from '@/types/common';
import { PageHeader } from '@/components/common/PageHeader';
import { MedicalDisclaimerBanner } from '@/components/common/MedicalDisclaimerBanner';
import { StatusBadge } from '@/components/common/StatusBadge';
import { ServiceState } from '@/components/common/ServiceState';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { formatDateTime } from '@/lib/utils';

const symptomFormSchema = z.object({
  primarySymptoms: z.string().min(10, 'Describe your symptoms with at least 10 characters'),
  duration: z.string().min(2, 'Specify how long symptoms have lasted'),
  severity: z.enum(['MILD', 'MODERATE', 'SEVERE', 'CRITICAL']),
  age: z.preprocess(
    (v) => {
      if (v === '' || v === null || v === undefined) return undefined;
      if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
      if (typeof v === 'string') {
        const trimmed = v.trim();
        if (trimmed === '') return undefined;
        const n = Number(trimmed);
        return Number.isFinite(n) ? n : v;
      }
      return v;
    },
    z.number({ required_error: 'Age is required', invalid_type_error: 'Age must be a valid number' })
      .int('Age must be a whole number')
      .min(1, 'Age must be between 1 and 120')
      .max(120, 'Age must be between 1 and 120'),
  ),
  biologicalSex: z.string().optional(),
  existingConditions: z.string().optional(),
  currentMedications: z.string().optional(),
  allergies: z.string().optional(),
  redFlagChecklist: z.object({
    chestPainOrPressure: z.boolean(),
    difficultyBreathing: z.boolean(),
    suddenWeaknessOrNumbness: z.boolean(),
    severeBleeding: z.boolean(),
    lossOfConsciousness: z.boolean(),
    suicidalOrSelfHarmThoughts: z.boolean(),
  }),
  aiProcessingConsentGranted: z.boolean().refine((v) => v === true, {
    message: 'Consent is required before AI processing.',
  }),
});

type SymptomFormValues = z.infer<typeof symptomFormSchema>;

const RED_FLAGS: { key: keyof SymptomFormValues['redFlagChecklist']; label: string }[] = [
  { key: 'chestPainOrPressure', label: 'Chest pain, tightness, or pressure' },
  { key: 'difficultyBreathing', label: 'Severe difficulty breathing or shortness of breath' },
  { key: 'suddenWeaknessOrNumbness', label: 'Sudden facial droop, weakness, numbness, or slurred speech' },
  { key: 'severeBleeding', label: 'Uncontrolled or severe bleeding' },
  { key: 'lossOfConsciousness', label: 'Fainting, seizures, or loss of consciousness' },
  { key: 'suicidalOrSelfHarmThoughts', label: 'Thoughts of self-harm or immediate crisis' },
];

export function SymptomAssistantPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedSessionId = searchParams.get('session');

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [isProcessing, setIsProcessing] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<SymptomAssessmentResult | null>(null);

  const {
    data: sessions,
    isLoading: sessionsLoading,
    error: sessionsError,
    refetch: refetchSessions,
  } = useApiQuery(() => patientService.getSymptomSessions(), []);

  useEffect(() => {
    if (!selectedSessionId) return;
    let active = true;
    setIsProcessing(true);
    setSubmitError(null);
    patientService
      .getSymptomSessionDetail(selectedSessionId)
      .then((detail) => {
        if (active) setResult(detail);
      })
      .catch((err: ApiError) => {
        if (active) setSubmitError(err.message || 'Could not load symptom session.');
      })
      .finally(() => {
        if (active) setIsProcessing(false);
      });
    return () => {
      active = false;
    };
  }, [selectedSessionId]);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    trigger,
    reset,
    formState: { errors },
  } = useForm<SymptomFormValues>({
    resolver: zodResolver(symptomFormSchema),
    defaultValues: {
      primarySymptoms: '',
      duration: '',
      severity: 'MILD',
      redFlagChecklist: {
        chestPainOrPressure: false,
        difficultyBreathing: false,
        suddenWeaknessOrNumbness: false,
        severeBleeding: false,
        lossOfConsciousness: false,
        suicidalOrSelfHarmThoughts: false,
      },
      aiProcessingConsentGranted: false,
    },
  });

  const severity = watch('severity');
  const redFlags = watch('redFlagChecklist');
  const consentGranted = watch('aiProcessingConsentGranted');
  const hasAnyRedFlag = Object.values(redFlags).some(Boolean);

  const handleNextStep = async () => {
    if (step === 1) {
      const valid = await trigger(['primarySymptoms', 'duration', 'severity']);
      if (valid) setStep(2);
    } else if (step === 2) {
      const valid = await trigger(['age']);
      if (valid) setStep(3);
    }
  };

  const onSubmit = async (values: SymptomFormValues) => {
    setIsProcessing(true);
    setSubmitError(null);
    try {
      const response = await patientService.submitSymptomAssessment({
        primarySymptoms: values.primarySymptoms,
        duration: values.duration,
        severity: values.severity as SymptomSeverity,
        age: values.age,
        biologicalSex: values.biologicalSex || undefined,
        existingConditions: values.existingConditions || undefined,
        currentMedications: values.currentMedications || undefined,
        allergies: values.allergies || undefined,
        redFlagChecklist: values.redFlagChecklist,
        aiProcessingConsentGranted: values.aiProcessingConsentGranted,
      });
      setResult(response);
      setSearchParams({ session: response.sessionId });
      await refetchSessions();
    } catch (err) {
      const apiErr = err as ApiError;
      setSubmitError(apiErr.message || 'Unable to process symptom assessment right now.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleStartNew = () => {
    setResult(null);
    setSearchParams({});
    setStep(1);
    setSubmitError(null);
    reset();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Symptom Assistant"
        description="Guided, explainable symptom navigation with built-in emergency screening."
        actions={
          result && (
            <Button variant="outline" size="sm" onClick={handleStartNew}>
              New Assessment
            </Button>
          )
        }
      />

      <MedicalDisclaimerBanner />

      {hasAnyRedFlag && !result && (
        <Alert variant="destructive">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Emergency Warning Screening Alert</AlertTitle>
          <AlertDescription>
            You selected one or more urgent red-flag symptoms. If you are experiencing a medical
            emergency right now, stop using this tool and call emergency medical services (e.g.,
            911) or go to the nearest emergency department immediately.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Main Guided Conversational Flow */}
        <div className="space-y-6 lg:col-span-8">
          {isProcessing ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-16 text-center">
                <Loader2 className="h-9 w-9 animate-spin text-teal-600" aria-hidden="true" />
                <h2 className="mt-4 text-lg font-semibold text-navy-900">
                  Evaluating symptom context &amp; safety factors...
                </h2>
                <p className="mt-1 max-w-md text-sm text-muted-foreground">
                  Reviewing symptom duration, medical history, and emergency screening rules to
                  prepare explainable next steps.
                </p>
              </CardContent>
            </Card>
          ) : result ? (
            <div className="space-y-5">
              {result.emergencyAlertTriggered && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                  <AlertTitle>Immediate Emergency Care Recommended</AlertTitle>
                  <AlertDescription>
                    {result.emergencyGuidance ||
                      'Based on your red-flag responses, please seek immediate emergency medical attention rather than waiting for a scheduled appointment.'}
                  </AlertDescription>
                </Alert>
              )}

              <Card className="shadow-card">
                <CardHeader className="border-b border-border/70">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-teal-600" aria-hidden="true" />
                      <CardTitle className="text-lg">Explainable Navigation Summary</CardTitle>
                    </div>
                    <StatusBadge status={result.urgencyLevel} />
                  </div>
                  <CardDescription>
                    Informational guidance generated {formatDateTime(result.createdAt)} — not a
                    confirmed medical diagnosis.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6 pt-5">
                  <div className="rounded-xl border border-border bg-muted/30 p-4 text-sm leading-relaxed text-navy-900">
                    {result.summary}
                  </div>

                  {result.explainableFactors.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-sm font-semibold text-navy-900">
                        Why MediBridge AI Suggested This Guidance
                      </h3>
                      <div className="space-y-2.5">
                        {result.explainableFactors.map((factor, idx) => (
                          <div
                            key={`${factor.factor}-${idx}`}
                            className="rounded-lg border border-border p-3.5 text-sm"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-navy-900">{factor.factor}</span>
                              <Badge
                                variant={
                                  factor.impact === 'CAUTION'
                                    ? 'warning'
                                    : factor.impact === 'SUPPORTING'
                                      ? 'secondary'
                                      : 'outline'
                                }
                              >
                                {factor.impact}
                              </Badge>
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                              {factor.explanation}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {result.uncertaintyNotes && (
                    <Alert variant="warning">
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                      <AlertTitle>Uncertainty &amp; Limitations</AlertTitle>
                      <AlertDescription>{result.uncertaintyNotes}</AlertDescription>
                    </Alert>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-xl border border-border p-4">
                      <h3 className="text-sm font-semibold text-navy-900">
                        Recommended Next Steps
                      </h3>
                      <ul className="mt-2.5 space-y-2 text-xs text-navy-800">
                        {result.recommendedNextSteps.map((stepItem, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <CheckCircle2
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600"
                              aria-hidden="true"
                            />
                            <span>{stepItem}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded-xl border border-border p-4">
                      <h3 className="text-sm font-semibold text-navy-900">
                        Questions to Ask Your Doctor
                      </h3>
                      <ul className="mt-2.5 space-y-2 text-xs text-navy-800">
                        {result.questionsForDoctor.map((question, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <HelpCircle
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-500"
                              aria-hidden="true"
                            />
                            <span>{question}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {result.recommendedSpecialties.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-muted-foreground">
                          Relevant Specialties:
                        </span>
                        {result.recommendedSpecialties.map((spec) => (
                          <Badge key={spec} variant="secondary">
                            {spec}
                          </Badge>
                        ))}
                      </div>
                      <Button variant="secondary" size="sm" asChild>
                        <Link to="/patient/doctors">
                          <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                          Find Verified Doctors
                        </Link>
                      </Button>
                    </div>
                  )}

                  <p className="rounded-lg bg-navy-50 p-3 text-xs text-navy-700">
                    {result.disclaimer}
                  </p>
                </CardContent>
              </Card>
            </div>
          ) : (
            <Card className="shadow-card">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-lg">Guided Symptom Intake</CardTitle>
                    <CardDescription>Step {step} of 3</CardDescription>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3].map((s) => (
                      <span
                        key={s}
                        className={`h-2 w-8 rounded-full ${
                          s <= step ? 'bg-teal-600' : 'bg-navy-100'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {submitError && (
                  <Alert variant="destructive" className="mb-5">
                    <AlertTitle>Assessment Error</AlertTitle>
                    <AlertDescription>{submitError}</AlertDescription>
                  </Alert>
                )}

                <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
                  {step === 1 && (
                    <div className="space-y-4">
                      <div className="space-y-1.5">
                        <Label htmlFor="sym-desc">What symptoms are you experiencing?</Label>
                        <Textarea
                          id="sym-desc"
                          rows={4}
                          placeholder="Describe location, triggers, and how symptoms feel..."
                          {...register('primarySymptoms')}
                        />
                        {errors.primarySymptoms && (
                          <p className="text-xs text-red-600">{errors.primarySymptoms.message}</p>
                        )}
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="sym-duration">Duration</Label>
                          <Input
                            id="sym-duration"
                            placeholder="e.g., 3 days, 2 hours, 4 weeks"
                            {...register('duration')}
                          />
                          {errors.duration && (
                            <p className="text-xs text-red-600">{errors.duration.message}</p>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="sym-severity">Current Severity</Label>
                          <Select
                            value={severity}
                            onValueChange={(val) =>
                              setValue('severity', val as SymptomSeverity, {
                                shouldValidate: true,
                              })
                            }
                          >
                            <SelectTrigger id="sym-severity">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="MILD">Mild — noticeable, daily routine intact</SelectItem>
                              <SelectItem value="MODERATE">Moderate — interfering with comfort</SelectItem>
                              <SelectItem value="SEVERE">Severe — significantly limiting</SelectItem>
                              <SelectItem value="CRITICAL">Critical — rapidly worsening</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </div>
                  )}

                  {step === 2 && (
                    <div className="space-y-4">
                      <p className="text-sm text-muted-foreground">
                        Optional medical context helps MediBridge AI tailor safety notes and doctor
                        preparation questions.
                      </p>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="sym-age">Age *</Label>
                          <Input
                            id="sym-age"
                            type="number"
                            min={1}
                            max={120}
                            step={1}
                            required
                            aria-invalid={Boolean(errors.age)}
                            {...register('age', { valueAsNumber: true })}
                          />
                          {errors.age && <p className="text-xs text-red-600">{errors.age.message}</p>}
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="sym-sex">Biological Sex (Optional)</Label>
                          <Input
                            id="sym-sex"
                            placeholder="e.g., Female, Male"
                            {...register('biologicalSex')}
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="sym-cond">Existing Medical Conditions (Optional)</Label>
                        <Input
                          id="sym-cond"
                          placeholder="e.g., Asthma, Hypertension, Type 2 Diabetes"
                          {...register('existingConditions')}
                        />
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="sym-meds">Current Medications (Optional)</Label>
                          <Input
                            id="sym-meds"
                            placeholder="List current prescriptions or OTC meds"
                            {...register('currentMedications')}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="sym-allergies">Known Allergies (Optional)</Label>
                          <Input
                            id="sym-allergies"
                            placeholder="e.g., Penicillin, Latex"
                            {...register('allergies')}
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {step === 3 && (
                    <div className="space-y-4">
                      <div>
                        <h3 className="text-sm font-semibold text-navy-900">
                          Emergency Warning Screening
                        </h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Check any urgent warning signs currently present so safety escalation can
                          be prioritized immediately.
                        </p>
                      </div>
                      <div className="space-y-2.5">
                        {RED_FLAGS.map((flag) => (
                          <label
                            key={flag.key}
                            className="flex cursor-pointer items-center gap-3 rounded-lg border border-border p-3 text-sm hover:bg-muted/40"
                          >
                            <Checkbox
                              checked={redFlags[flag.key]}
                              onCheckedChange={(checked) =>
                                setValue(`redFlagChecklist.${flag.key}`, Boolean(checked))
                              }
                            />
                            <span className="text-navy-900">{flag.label}</span>
                          </label>
                        ))}
                      </div>

                      <div className="rounded-lg border border-teal-200 bg-teal-50/40 p-3">
                        <label className="flex cursor-pointer items-start gap-3 text-sm">
                          <Checkbox
                            checked={consentGranted}
                            onCheckedChange={(checked) =>
                              setValue('aiProcessingConsentGranted', Boolean(checked), { shouldValidate: true })
                            }
                          />
                          <span className="text-navy-900">
                            I consent to MediBridge AI processing the information I provided for healthcare navigation guidance.
                            I understand this is not a medical diagnosis and that only the minimum necessary information is used.
                          </span>
                        </label>
                        {errors.aiProcessingConsentGranted && (
                          <p className="mt-2 text-xs text-red-600">{errors.aiProcessingConsentGranted.message}</p>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t border-border pt-4">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={step === 1}
                      onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                    >
                      Back
                    </Button>
                    {step < 3 ? (
                      <Button type="button" variant="secondary" onClick={() => void handleNextStep()}>
                        Continue
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    ) : (
                      <Button type="submit" variant="secondary">
                        Generate Explainable Guidance
                      </Button>
                    )}
                  </div>
                </form>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Session History Sidebar */}
        <div className="lg:col-span-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Previous Assessments</CardTitle>
              <CardDescription>Loaded from your authenticated history</CardDescription>
            </CardHeader>
            <CardContent>
              <ServiceState
                isLoading={sessionsLoading}
                error={sessionsError}
                isEmpty={(sessions ?? []).length === 0}
                emptyIcon={Activity}
                emptyTitle="No past sessions"
                emptyDescription="Completed symptom assessments will appear here."
                onRetry={() => void refetchSessions()}
                loadingRows={2}
              >
                <div className="space-y-2.5">
                  {(sessions ?? []).map((s) => (
                    <button
                      key={s.sessionId}
                      type="button"
                      onClick={() => setSearchParams({ session: s.sessionId })}
                      className={`w-full rounded-lg border p-3 text-left transition-colors ${
                        selectedSessionId === s.sessionId
                          ? 'border-teal-500 bg-teal-50/50'
                          : 'border-border hover:bg-muted/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <StatusBadge status={s.urgencyLevel} />
                        <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatDateTime(s.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-xs font-medium text-navy-900">
                        {s.primarySymptoms}
                      </p>
                    </button>
                  ))}
                </div>
              </ServiceState>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
