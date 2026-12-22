import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUp,
  Bot,
  CheckCircle2,
  ExternalLink,
  FileText,
  HelpCircle,
  History,
  Info,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Stethoscope,
  UploadCloud,
  X,
} from 'lucide-react';
import { assistantService } from '@/services/api/assistantService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type {
  AssistantConversation,
  AssistantConversationReport,
  AssistantMessage,
  AssistantSendMessageRequest,
  AssistantStructuredSymptomContext,
  SymptomAssessmentInput,
  SymptomSeverity,
} from '@/types/ai';
import type { ApiError } from '@/types/common';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cn, formatDateTime, formatFileSize } from '@/lib/utils';

const MAX_MESSAGE_CHARS = 20000;
const MAX_PDF_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

const RESPONSE_BADGE_LABELS: Record<string, string> = {
  GREETING: 'Health Assistant',
  EMERGENCY_ESCALATION: 'Emergency Safety Notice',
  CONSENT_REQUIRED: 'AI Consent Needed',
  CLARIFICATION: 'Follow-up Needed',
  SYMPTOM_ASSESSMENT: 'Symptom Guidance',
  REPORT_ANALYSIS: 'Report Review',
  COMBINED_ANALYSIS: 'Symptom + Report Analysis',
  GENERAL_GUIDANCE: 'Health Education',
  AI_UNAVAILABLE: 'Temporarily Unavailable',
  CAPABILITY_DISABLED: 'Feature Unavailable',
  OUT_OF_SCOPE: 'Health Assistant',
};

const STARTER_PROMPTS = [
  {
    title: 'Check symptoms',
    prompt: 'I have had a headache and fatigue since yesterday.',
    icon: Stethoscope,
  },
  {
    title: 'Explain a lab report',
    prompt: 'Explain my latest CBC blood report and highlight any abnormal values.',
    icon: FileText,
  },
  {
    title: 'Combine symptoms & report',
    prompt: 'I have fatigue; please check my blood report too.',
    icon: Activity,
  },
  {
    title: 'General health question',
    prompt: 'What is hypertension and what are simple ways to help prevent it?',
    icon: Sparkles,
  },
] as const;

const RED_FLAGS: { key: keyof SymptomAssessmentInput['redFlagChecklist']; label: string }[] = [
  { key: 'chestPainOrPressure', label: 'Chest pain, tightness, or pressure' },
  { key: 'difficultyBreathing', label: 'Severe difficulty breathing or shortness of breath' },
  { key: 'suddenWeaknessOrNumbness', label: 'Sudden weakness, numbness, or slurred speech' },
  { key: 'severeBleeding', label: 'Uncontrolled or severe bleeding' },
  { key: 'lossOfConsciousness', label: 'Fainting, seizures, or loss of consciousness' },
  { key: 'suicidalOrSelfHarmThoughts', label: 'Thoughts of self-harm or immediate crisis' },
];

interface SymptomDraft {
  primarySymptoms: string;
  duration: string;
  severity: SymptomSeverity;
  age: string;
  biologicalSex: string;
  existingConditions: string;
  currentMedications: string;
  allergies: string;
  redFlagChecklist: SymptomAssessmentInput['redFlagChecklist'];
}

interface ExtractedMetricRow {
  parameterName: string;
  value: string;
  unit?: string;
  referenceRange?: string;
  flag?: string;
  plainLanguageNote?: string;
}

interface KnowledgeSourceLink {
  name: string;
  url: string;
  publisher?: string;
}

interface PendingOptimisticUserMessage {
  id: string;
  content: string;
  fileName?: string;
  fileSize?: number;
  createdAt: string;
}

const EMPTY_SYMPTOM_DRAFT: SymptomDraft = {
  primarySymptoms: '',
  duration: '',
  severity: 'MILD',
  age: '',
  biologicalSex: '',
  existingConditions: '',
  currentMedications: '',
  allergies: '',
  redFlagChecklist: {
    chestPainOrPressure: false,
    difficultyBreathing: false,
    suddenWeaknessOrNumbness: false,
    severeBleeding: false,
    lossOfConsciousness: false,
    suicidalOrSelfHarmThoughts: false,
  },
};

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

function asBoolean(value: unknown): boolean {
  return value === true;
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function asMetricList(value: unknown): ExtractedMetricRow[] {
  if (!Array.isArray(value)) return [];
  const rows: ExtractedMetricRow[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const parameterName = asString(raw.parameterName);
    const metricValue = raw.value !== undefined && raw.value !== null ? String(raw.value) : '';
    if (!parameterName || !metricValue) continue;
    rows.push({
      parameterName,
      value: metricValue,
      unit: asString(raw.unit),
      referenceRange: asString(raw.referenceRange),
      flag: asString(raw.flag),
      plainLanguageNote: asString(raw.plainLanguageNote),
    });
  }
  return rows;
}

function asSourceList(value: unknown): KnowledgeSourceLink[] {
  if (!Array.isArray(value)) return [];
  const sources: KnowledgeSourceLink[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const name = asString(raw.name);
    const url = asString(raw.url);
    if (!name || !url || !url.startsWith('https://')) continue;
    sources.push({ name, url, publisher: asString(raw.publisher) });
  }
  return sources;
}

function asAttachedReport(structured?: Record<string, unknown> | null): {
  fileName: string;
  reportType?: string;
  reportDate?: string;
  analysisStatus?: string;
} | null {
  if (!structured) return null;
  const raw = structured.attachedReport;
  if (!raw || typeof raw !== 'object') return null;
  const map = raw as Record<string, unknown>;
  const fileName = asString(map.fileName);
  if (!fileName) return null;
  return {
    fileName,
    reportType: asString(map.reportType),
    reportDate: asString(map.reportDate),
    analysisStatus: asString(map.analysisStatus),
  };
}

function hasAnySymptomDraftValue(draft: SymptomDraft): boolean {
  const hasRedFlag = Object.values(draft.redFlagChecklist).some(Boolean);
  return (
    draft.primarySymptoms.trim().length > 0 ||
    draft.duration.trim().length > 0 ||
    draft.age.trim().length > 0 ||
    draft.biologicalSex.trim().length > 0 ||
    draft.existingConditions.trim().length > 0 ||
    draft.currentMedications.trim().length > 0 ||
    draft.allergies.trim().length > 0 ||
    hasRedFlag
  );
}

function buildSymptomContext(draft: SymptomDraft): AssistantStructuredSymptomContext {
  const parsedAge = Number.parseInt(draft.age, 10);
  return {
    primarySymptoms: draft.primarySymptoms.trim() || undefined,
    duration: draft.duration.trim() || undefined,
    severity: draft.severity,
    age: Number.isFinite(parsedAge) && parsedAge > 0 ? parsedAge : undefined,
    biologicalSex: draft.biologicalSex.trim() || undefined,
    existingConditions: draft.existingConditions.trim() || undefined,
    currentMedications: draft.currentMedications.trim() || undefined,
    allergies: draft.allergies.trim() || undefined,
    redFlagChecklist: draft.redFlagChecklist,
  };
}

function buildActivitySteps(message: string, hasFile: boolean): string[] {
  const lower = message.toLowerCase();
  const hasSymptomWords =
    /\b(symptom|pain|ache|fever|cough|headache|migraine|nausea|rash|dizzy|fatigue|tired|swelling|throat|stomach|cramp|weak|bleed|breath|chest)\b/.test(
      lower,
    );
  const hasReportWords =
    hasFile ||
    /\b(report|lab|blood|cbc|wbc|rbc|hemoglobin|platelet|glucose|hba1c|cholesterol|lipid|thyroid|tsh|pdf|result|abnormal|uploaded)\b/.test(
      lower,
    );

  if (hasSymptomWords && hasReportWords) {
    return [
      'Understanding your request...',
      hasFile ? 'Uploading and reading medical report...' : 'Reviewing medical report...',
      'Analyzing symptoms...',
      'Connecting symptom and report findings...',
      'Preparing your response...',
    ];
  }
  if (hasReportWords) {
    return [
      'Understanding your request...',
      hasFile ? 'Uploading medical report...' : 'Reviewing medical report...',
      'Checking extracted values and reference ranges...',
      'Preparing your response...',
    ];
  }
  if (hasSymptomWords) {
    return [
      'Understanding your request...',
      'Analyzing symptoms...',
      'Preparing your response...',
    ];
  }
  return ['Understanding your request...', 'Preparing your response...'];
}

function ExtractedMetricsTable({
  metrics,
  fileName,
  reportDate,
  facilityName,
  analysisStatus,
  warnings,
}: {
  metrics: ExtractedMetricRow[];
  fileName?: string;
  reportDate?: string;
  facilityName?: string;
  analysisStatus?: string;
  warnings: string[];
}) {
  if (metrics.length === 0 && warnings.length === 0) return null;
  return (
    <div className="mt-3 rounded-xl border border-teal-200/80 bg-teal-50/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-navy-900">
          <FileText className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
          <span>Extracted report values{fileName ? ` · ${fileName}` : ''}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {reportDate && (
            <Badge variant="outline" className="bg-white text-[10px] font-normal">
              Report date: {reportDate}
            </Badge>
          )}
          {facilityName && (
            <Badge variant="outline" className="bg-white text-[10px] font-normal">
              {facilityName}
            </Badge>
          )}
          {analysisStatus && <StatusBadge status={analysisStatus} />}
        </div>
      </div>

      {metrics.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-border bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-slate-50 text-[11px] font-semibold text-navy-800">
              <tr>
                <th className="px-3 py-2">Parameter</th>
                <th className="px-3 py-2">Value</th>
                <th className="px-3 py-2">Reference</th>
                <th className="px-3 py-2">Flag</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {metrics.slice(0, 15).map((m, idx) => (
                <tr key={`${m.parameterName}-${idx}`}>
                  <td className="px-3 py-2 font-medium text-navy-900">{m.parameterName}</td>
                  <td className="px-3 py-2 font-semibold text-navy-900">
                    {m.value} {m.unit ?? ''}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{m.referenceRange ?? '—'}</td>
                  <td className="px-3 py-2">
                    {m.flag ? <StatusBadge status={m.flag} /> : <span className="text-muted-foreground">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-border/60 bg-slate-50/70 px-3 py-1.5 text-[10px] text-muted-foreground">
            Source values extracted directly from the uploaded document (original units, reference ranges, and dates preserved).
            {metrics.length > 15 ? ` Showing 15 of ${metrics.length} parameters.` : ''}
          </p>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] text-amber-900">
          <p className="font-semibold">Document extraction notes</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {warnings.map((w, idx) => (
              <li key={`warn-${idx}`}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function GuidanceSection({
  title,
  items,
  icon: Icon,
}: {
  title: string;
  items: string[];
  icon: typeof CheckCircle2;
}) {
  if (items.length === 0) return null;
  return (
    <div className="rounded-xl border border-border/80 bg-slate-50/60 p-3">
      <h4 className="text-xs font-semibold text-navy-900">{title}</h4>
      <ul className="mt-1.5 space-y-1.5 text-xs text-navy-800">
        {items.map((item, index) => (
          <li key={`${title}-${index}`} className="flex items-start gap-2">
            <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600" aria-hidden="true" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AssistantMessageBubble({
  message,
  previousUserMessage,
  isSending,
  onRetryWithConsent,
}: {
  message: AssistantMessage;
  previousUserMessage?: string;
  isSending: boolean;
  onRetryWithConsent: (text: string) => void;
}) {
  const output = message.structuredOutput ?? {};
  const responseType = asString(output.responseType) ?? 'ASSISTANT_MESSAGE';
  const urgencyLevel = asString(output.urgencyLevel);
  const summary = asString(output.summary) ?? message.content;
  const keyPoints = asStringList(output.keyPoints);
  const limitations = asStringList(output.limitations);
  const nextSteps = asStringList(output.nextSteps);
  const questionsForDoctor = asStringList(output.questionsForDoctor).length
    ? asStringList(output.questionsForDoctor)
    : asStringList(output.recommendedQuestionsForDoctor);
  const recommendedSpecialties = asStringList(output.recommendedSpecialties);
  const emergencyGuidance = asString(output.emergencyGuidance);
  const disclaimer = asString(output.disclaimer);
  const failureReason = asString(output.reason);
  const isEmergency = responseType === 'EMERGENCY_ESCALATION' || asBoolean(output.emergencyAlertTriggered);
  const isConsentRequired = responseType === 'CONSENT_REQUIRED';
  const isCombined = responseType === 'COMBINED_ANALYSIS';
  const isReportResponse = responseType === 'REPORT_ANALYSIS' || isCombined;
  const aiUsed = asBoolean(output.aiUsed);

  const extractedMetrics = asMetricList(output.extractedMetrics);
  const focusedMetrics = asMetricList(output.focusedMetrics);
  const unclearWarnings = asStringList(output.unclearDataWarnings);
  const knowledgeSources = asSourceList(output.knowledgeSources);
  const fileName = asString(output.fileName);
  const reportDate = asString(output.reportDate);
  const facilityName = asString(output.labOrFacilityName);
  const analysisStatus = asString(output.analysisStatus);

  const badgeLabel = RESPONSE_BADGE_LABELS[responseType] ?? 'Health Assistant';
  const showDisclaimerLine =
    disclaimer && responseType !== 'GREETING' && responseType !== 'CONSENT_REQUIRED';

  return (
    <div className="flex gap-3">
      <div
        className={cn(
          'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full shadow-sm',
          isEmergency
            ? 'bg-red-100 text-red-700'
            : isCombined
              ? 'bg-gradient-to-br from-teal-600 to-navy-800 text-white'
              : 'bg-teal-100 text-teal-700',
        )}
        aria-hidden="true"
      >
        {isEmergency ? <ShieldAlert className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
      </div>

      <div className="min-w-0 flex-1 max-w-[90%] space-y-1.5">
        <div
          className={cn(
            'rounded-2xl rounded-tl-sm border px-4 py-3.5 shadow-soft',
            isEmergency ? 'border-red-200 bg-red-50/40' : 'border-border/80 bg-white',
          )}
        >
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-navy-800">
              {isCombined ? (
                <Activity className="h-3 w-3 text-teal-700" aria-hidden="true" />
              ) : isReportResponse ? (
                <FileText className="h-3 w-3 text-teal-700" aria-hidden="true" />
              ) : responseType === 'SYMPTOM_ASSESSMENT' ? (
                <Stethoscope className="h-3 w-3 text-teal-700" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3 w-3 text-teal-700" aria-hidden="true" />
              )}
              {badgeLabel}
            </span>
            {urgencyLevel && urgencyLevel !== 'ROUTINE_CARE' && <StatusBadge status={urgencyLevel} />}
            {aiUsed && (
              <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-medium text-teal-700">
                AI-assisted
              </span>
            )}
          </div>

          {isEmergency && (
            <Alert variant="destructive" className="mb-3">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <AlertTitle>Immediate emergency evaluation recommended</AlertTitle>
              <AlertDescription>{emergencyGuidance || summary}</AlertDescription>
            </Alert>
          )}

          <p className="whitespace-pre-wrap text-sm leading-relaxed text-navy-900">{summary}</p>

          {responseType === 'AI_UNAVAILABLE' && (
  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3">
    <p className="text-xs font-semibold text-amber-950">
      Why no AI response was produced
    </p>
    <p className="mt-1 text-xs text-amber-900">
      {failureReason || 'The AI provider could not produce a response. No AI-generated clinical guidance was produced.'}
    </p>
    <p className="mt-2 text-[11px] text-amber-800">
      This is different from declining AI consent or disabling a capability. Local emergency screening still ran.
    </p>
  </div>
)}
          {isConsentRequired && previousUserMessage && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/60 p-3">
              <p className="flex-1 text-xs text-navy-800">
                No message was sent to an AI model. Give one-time consent to analyze this message with AI:
              </p>
              <Button
                size="sm"
                variant="secondary"
                disabled={isSending}
                onClick={() => onRetryWithConsent(previousUserMessage)}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Allow AI & Retry
              </Button>
            </div>
          )}

          {focusedMetrics.length > 0 && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {focusedMetrics.map((m, idx) => (
                <div
                  key={`focused-${m.parameterName}-${idx}`}
                  className="rounded-xl border border-teal-200 bg-teal-50/40 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-navy-900">{m.parameterName}</span>
                    {m.flag && <StatusBadge status={m.flag} />}
                  </div>
                  <p className="mt-1 text-lg font-bold text-navy-900">
                    {m.value}{' '}
                    {m.unit && <span className="text-xs font-medium text-muted-foreground">{m.unit}</span>}
                  </p>
                  {m.referenceRange && (
                    <p className="text-[11px] text-muted-foreground">Reference range: {m.referenceRange}</p>
                  )}
                  {m.plainLanguageNote && (
                    <p className="mt-1 text-[11px] text-navy-700">{m.plainLanguageNote}</p>
                  )}
                </div>
              ))}
            </div>
          )}

          {isReportResponse && (extractedMetrics.length > 0 || unclearWarnings.length > 0) && (
            <ExtractedMetricsTable
              metrics={extractedMetrics}
              fileName={fileName}
              reportDate={reportDate}
              facilityName={facilityName}
              analysisStatus={analysisStatus}
              warnings={unclearWarnings}
            />
          )}

          {responseType !== 'GREETING' &&
            (nextSteps.length > 0 || questionsForDoctor.length > 0 || (keyPoints.length > 0 && !isReportResponse)) && (
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                {!isReportResponse && keyPoints.length > 0 && (
                  <GuidanceSection title="Key points" items={keyPoints} icon={Sparkles} />
                )}
                {nextSteps.length > 0 && (
                  <GuidanceSection title="Suggested next steps" items={nextSteps} icon={CheckCircle2} />
                )}
                {questionsForDoctor.length > 0 && (
                  <GuidanceSection title="Questions for your clinician" items={questionsForDoctor} icon={HelpCircle} />
                )}
              </div>
            )}

          {recommendedSpecialties.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-muted-foreground">Suggested specialty:</span>
              {recommendedSpecialties.map((specialty) => (
                <Badge key={specialty} variant="secondary" className="text-[11px]">
                  {specialty}
                </Badge>
              ))}
            </div>
          )}

          {knowledgeSources.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5">
              <span className="text-[11px] font-medium text-muted-foreground">Sources:</span>
              {knowledgeSources.slice(0, 3).map((src) => (
                <a
                  key={src.url}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-slate-50 px-2.5 py-0.5 text-[11px] text-teal-700 transition-colors hover:border-teal-300 hover:bg-teal-50"
                >
                  {src.name}
                  <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                </a>
              ))}
            </div>
          )}

          {limitations.length > 0 && responseType !== 'GREETING' && (
            <details className="mt-2.5 text-[11px] text-muted-foreground">
              <summary className="cursor-pointer font-medium hover:text-navy-800">
                Limitations & safety notes
              </summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {limitations.map((item, idx) => (
                  <li key={`lim-${idx}`}>{item}</li>
                ))}
              </ul>
            </details>
          )}

          {showDisclaimerLine && (
            <p className="mt-2.5 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
              {disclaimer}
            </p>
          )}
        </div>
        <p className="px-1 text-[10px] text-muted-foreground">{formatDateTime(message.createdAt)}</p>
      </div>
    </div>
  );
}

function UserMessageBubble({
  message,
  optimisticFile,
}: {
  message: { content: string; createdAt: string; structuredOutput?: Record<string, unknown> | null };
  optimisticFile?: { fileName: string; fileSize?: number };
}) {
  const attached = asAttachedReport(message.structuredOutput);
  const fileLabel = attached?.fileName ?? optimisticFile?.fileName;

  return (
    <div className="flex justify-end">
      <div className="max-w-[82%] space-y-1">
        <div className="rounded-2xl rounded-br-sm bg-navy-900 px-4 py-3 text-sm text-white shadow-soft">
          {fileLabel && (
            <div className="mb-2 inline-flex max-w-full items-center gap-2 rounded-lg bg-white/15 px-2.5 py-1.5 text-xs text-teal-100">
              <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate font-medium">{fileLabel}</span>
              {optimisticFile?.fileSize ? (
                <span className="shrink-0 text-[10px] text-white/70">
                  {formatFileSize(optimisticFile.fileSize)}
                </span>
              ) : null}
              {attached?.reportDate ? (
                <span className="shrink-0 text-[10px] text-white/70">{attached.reportDate}</span>
              ) : null}
            </div>
          )}
          <p className="whitespace-pre-wrap break-words leading-relaxed">{message.content}</p>
        </div>
        <p className="pr-1 text-right text-[10px] text-muted-foreground">
          {formatDateTime(message.createdAt)}
        </p>
      </div>
    </div>
  );
}

function ConversationItem({
  conversation,
  selected,
  onSelect,
}: {
  conversation: AssistantConversation;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'group w-full rounded-xl px-3 py-2.5 text-left transition-colors',
        selected
          ? 'bg-teal-50 text-teal-900 ring-1 ring-teal-200'
          : 'text-navy-800 hover:bg-slate-100',
      )}
    >
      <p className="truncate text-xs font-medium">{conversation.title || 'New health chat'}</p>
      {(conversation.lastMessageAt || conversation.updatedAt) && (
        <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
          {formatDateTime(conversation.lastMessageAt || conversation.updatedAt)}
        </p>
      )}
    </button>
  );
}

export function MultiAgentAssistantPage() {
  const {
    data: status,
    isLoading: statusLoading,
    error: statusError,
    refetch: refetchStatus,
  } = useApiQuery(() => assistantService.getStatus(), []);

  const assistantEnabled = status?.enabled === true;

  const {
    data: conversations,
    isLoading: conversationsLoading,
    error: conversationsError,
    refetch: refetchConversations,
  } = useApiQuery(() => assistantService.listConversations(), [], assistantEnabled);

  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [creatingConversation, setCreatingConversation] = useState(false);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const {
    data: messages,
    isLoading: messagesLoading,
    error: messagesError,
    refetch: refetchMessages,
  } = useApiQuery(
    () =>
      selectedConversationId
        ? assistantService.listMessages(selectedConversationId)
        : Promise.resolve([]),
    [selectedConversationId],
    assistantEnabled && Boolean(selectedConversationId),
  );

  const { data: conversationReports, refetch: refetchConversationReports } = useApiQuery(
    () =>
      selectedConversationId
        ? assistantService.listConversationReports(selectedConversationId)
        : Promise.resolve([]),
    [selectedConversationId],
    assistantEnabled && Boolean(selectedConversationId),
  );

  const [draft, setDraft] = useState('');
  const [consentGranted, setConsentGranted] = useState(false);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [isDragging, setIsDragging] = useState(false);

  const [symptomModalOpen, setSymptomModalOpen] = useState(false);
  const [symptomDraft, setSymptomDraft] = useState<SymptomDraft>(EMPTY_SYMPTOM_DRAFT);

  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [optimisticUserMsg, setOptimisticUserMsg] = useState<PendingOptimisticUserMessage | null>(null);
  const [activitySteps, setActivitySteps] = useState<string[]>([]);
  const [activityIndex, setActivityIndex] = useState(0);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedConversation = useMemo(
    () => (conversations ?? []).find((c) => c.id === selectedConversationId) ?? null,
    [conversations, selectedConversationId],
  );

  useEffect(() => {
    if (!selectedConversationId && (conversations ?? []).length > 0) {
      setSelectedConversationId(conversations![0].id);
    }
  }, [conversations, selectedConversationId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, optimisticUserMsg, isSending]);

  // Subtle step-by-step agent activity visualization while a request is in flight.
  useEffect(() => {
    if (!isSending || activitySteps.length <= 1) return;
    setActivityIndex(0);
    const timer = window.setInterval(() => {
      setActivityIndex((idx) => (idx < activitySteps.length - 1 ? idx + 1 : idx));
    }, 1100);
    return () => window.clearInterval(timer);
  }, [isSending, activitySteps]);

  const overLimit = draft.length > MAX_MESSAGE_CHARS;
  const symptomDetailsAttached = hasAnySymptomDraftValue(symptomDraft);

  const validateAndAttachFile = (file: File | undefined) => {
    setFileError(null);
    if (!file) return;
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setFileError('Only PDF medical reports (.pdf) are supported right now.');
      setAttachedFile(null);
      return;
    }
    if (file.size === 0) {
      setFileError('The selected PDF file is empty.');
      setAttachedFile(null);
      return;
    }
    if (file.size > MAX_PDF_SIZE_BYTES) {
      setFileError('PDF file exceeds the 15 MB upload limit.');
      setAttachedFile(null);
      return;
    }
    setAttachedFile(file);
  };

  const resetComposer = () => {
    setDraft('');
    setAttachedFile(null);
    setFileError(null);
    setUploadProgress(0);
    setConsentGranted(false);
    setSymptomDraft(EMPTY_SYMPTOM_DRAFT);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleNewChat = async () => {
    setCreatingConversation(true);
    setSendError(null);
    setFileError(null);
    try {
      const conversation = await assistantService.createConversation('New health chat');
      setSelectedConversationId(conversation.id);
      resetComposer();
      setMobileHistoryOpen(false);
      await refetchConversations();
      composerRef.current?.focus();
    } catch (err) {
      setSendError((err as ApiError).message || 'Could not start a new conversation.');
    } finally {
      setCreatingConversation(false);
    }
  };

  const ensureConversation = async (): Promise<string | null> => {
    if (selectedConversationId) return selectedConversationId;
    try {
      const conversation = await assistantService.createConversation('New health chat');
      setSelectedConversationId(conversation.id);
      await refetchConversations();
      return conversation.id;
    } catch (err) {
      setSendError((err as ApiError).message || 'Could not start a conversation.');
      return null;
    }
  };

  const sendPayload = async (options?: { overrideText?: string; forceConsent?: boolean }) => {
    const text = (options?.overrideText ?? draft).trim();
    const fileToSend = options?.overrideText ? null : attachedFile;
    const useConsent = options?.forceConsent ?? consentGranted;

    if (!text && !fileToSend) {
      setSendError('Type a message or attach a PDF medical report to get started.');
      return;
    }
    if (text.length > MAX_MESSAGE_CHARS) {
      setSendError(`Message is too long (${text.length.toLocaleString()} / ${MAX_MESSAGE_CHARS.toLocaleString()} characters).`);
      return;
    }

    const conversationId = await ensureConversation();
    if (!conversationId) return;

    const displayMessage =
      text || (fileToSend ? `Please review my uploaded medical report (${fileToSend.name}).` : '');

    setSendError(null);
    setFileError(null);
    setUploadProgress(0);
    setActivitySteps(buildActivitySteps(displayMessage, Boolean(fileToSend)));
    setOptimisticUserMsg({
      id: `pending-${Date.now()}`,
      content: displayMessage,
      fileName: fileToSend?.name,
      fileSize: fileToSend?.size,
      createdAt: new Date().toISOString(),
    });
    setIsSending(true);

    try {
      const locale = typeof navigator !== 'undefined' ? navigator.language.slice(0, 16) : undefined;
      if (fileToSend) {
        await assistantService.uploadReportAndMessage(
          conversationId,
          {
            file: fileToSend,
            message: text || undefined,
            aiConsentGranted: useConsent,
            locale,
          },
          (percent) => setUploadProgress(percent),
        );
      } else {
        const payload: AssistantSendMessageRequest = {
          message: text,
          aiConsentGranted: useConsent,
          locale,
        };
        if (!options?.overrideText && symptomDetailsAttached) {
          payload.symptomContext = buildSymptomContext(symptomDraft);
        }
        await assistantService.sendMessage(conversationId, payload);
      }

      if (!options?.overrideText) {
        resetComposer();
      }
      await Promise.all([refetchMessages(), refetchConversations(), refetchConversationReports()]);
    } catch (err) {
      const apiErr = err as ApiError;
      setSendError(
        apiErr.isServiceUnavailable
          ? 'The MediBridge Health Assistant is temporarily unavailable. Please verify the backend is running and try again.'
          : apiErr.message || 'Could not process your request. Please try again.',
      );
    } finally {
      setIsSending(false);
      setOptimisticUserMsg(null);
      setUploadProgress(0);
      composerRef.current?.focus();
    }
  };

  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (!isSending) void sendPayload();
    }
  };

  const handleDragOver = (event: React.DragEvent) => {
    event.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: React.DragEvent) => {
    event.preventDefault();
    if (event.currentTarget === event.target) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) validateAndAttachFile(file);
  };

  const updateSymptom = <K extends keyof SymptomDraft>(key: K, value: SymptomDraft[K]) => {
    setSymptomDraft((current) => ({ ...current, [key]: value }));
  };

  const renderedMessages = messages ?? [];
  const hasMessages = renderedMessages.length > 0 || Boolean(optimisticUserMsg);

  const renderSidebarContent = (onSelectClose?: () => void) => (
    <div className="flex h-full flex-col">
      <div className="p-3">
        <Button
          variant="secondary"
          size="sm"
          className="w-full justify-start gap-2"
          onClick={() => void handleNewChat()}
          disabled={creatingConversation}
        >
          {creatingConversation ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Plus className="h-4 w-4" aria-hidden="true" />
          )}
          New chat
        </Button>
      </div>

      <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        Recent chats
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-3">
        <ServiceState
          isLoading={conversationsLoading}
          error={conversationsError}
          isEmpty={(conversations ?? []).length === 0}
          emptyIcon={MessageSquarePlus}
          emptyTitle="No chats yet"
          emptyDescription="Start a conversation below."
          onRetry={() => void refetchConversations()}
          loadingRows={2}
        >
          <div className="space-y-1">
            {(conversations ?? []).map((conversation) => (
              <ConversationItem
                key={conversation.id}
                conversation={conversation}
                selected={conversation.id === selectedConversationId}
                onSelect={() => {
                  setSelectedConversationId(conversation.id);
                  setSendError(null);
                  resetComposer();
                  onSelectClose?.();
                }}
              />
            ))}
          </div>
        </ServiceState>
      </div>

      {(conversationReports ?? []).length > 0 && (
        <div className="border-t border-border/70 p-3">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Reports in this chat
          </p>
          <div className="space-y-1.5">
            {(conversationReports as AssistantConversationReport[]).slice(0, 4).map((rep) => (
              <div
                key={rep.reportId}
                className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-navy-800"
              >
                <FileText className="h-3.5 w-3.5 shrink-0 text-teal-600" aria-hidden="true" />
                <span className="truncate flex-1" title={rep.fileName}>
                  {rep.fileName}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-[calc(100vh-8rem)] min-h-[600px] flex-col">
      <ServiceState
        isLoading={statusLoading}
        error={statusError}
        onRetry={() => void refetchStatus()}
        loadingRows={2}
      >
        {status && !status.enabled && (
          <Card className="border-amber-200 bg-amber-50/40">
            <CardContent className="py-10">
              <div className="mx-auto max-w-xl text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-800">
                  <ShieldAlert className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="text-lg font-semibold text-navy-900">Health Assistant is not enabled</h2>
                <p className="mt-2 text-sm text-navy-800">{status.featureMessage}</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  Set <code>ASSISTANT_ENABLED=true</code> in the backend environment to activate the unified Health Assistant.
                  Your reports, appointments, and profile remain accessible.
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        {status && status.enabled && (
          <div className="flex flex-1 overflow-hidden rounded-2xl border border-border bg-white shadow-soft">
            {/* Desktop collapsible conversation sidebar */}
            {sidebarOpen && (
              <aside className="hidden w-64 shrink-0 border-r border-border/80 bg-slate-50/60 lg:flex lg:flex-col">
                {renderSidebarContent()}
              </aside>
            )}

            {/* Mobile conversation history dialog */}
            <Dialog open={mobileHistoryOpen} onOpenChange={setMobileHistoryOpen}>
              <DialogContent className="max-w-xs p-0">
                <DialogHeader className="border-b border-border px-4 py-3">
                  <DialogTitle className="text-sm">Conversation history</DialogTitle>
                  <DialogDescription className="text-xs">
                    Switch between your private Health Assistant chats.
                  </DialogDescription>
                </DialogHeader>
                <div className="max-h-[65vh]">{renderSidebarContent(() => setMobileHistoryOpen(false))}</div>
              </DialogContent>
            </Dialog>

            {/* Main unified chatbot surface */}
            <div
              className="relative flex min-w-0 flex-1 flex-col bg-slate-50/30"
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              {isDragging && (
                <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-teal-500 bg-teal-50/90 text-teal-900">
                  <UploadCloud className="h-10 w-10 text-teal-600" aria-hidden="true" />
                  <p className="mt-2 text-sm font-semibold">Drop your medical report PDF here</p>
                  <p className="text-xs text-teal-700">PDF only, up to 15 MB</p>
                </div>
              )}

              {/* Compact chat header */}
              <header className="flex items-center justify-between gap-2 border-b border-border/80 bg-white px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="hidden h-8 w-8 lg:inline-flex"
                    onClick={() => setSidebarOpen((open) => !open)}
                    title={sidebarOpen ? 'Hide chat history' : 'Show chat history'}
                    aria-label={sidebarOpen ? 'Hide chat history' : 'Show chat history'}
                  >
                    <History className="h-4 w-4 text-navy-700" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 lg:hidden"
                    onClick={() => setMobileHistoryOpen(true)}
                    aria-label="Open chat history"
                  >
                    <History className="h-4 w-4 text-navy-700" aria-hidden="true" />
                  </Button>

                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal-600 to-navy-800 text-white">
                    <Bot className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h1 className="truncate text-sm font-semibold text-navy-900">
                      {selectedConversation?.title && selectedConversation.title !== 'New health chat'
                        ? selectedConversation.title
                        : 'Health Assistant'}
                    </h1>
                    <p className="truncate text-[11px] text-muted-foreground">
                      Symptoms, lab reports & health questions in one chat
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="lg:hidden"
                    onClick={() => void handleNewChat()}
                    disabled={creatingConversation}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">New</span>
                  </Button>

                  <Dialog>
                    <DialogTrigger asChild>
                      <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-navy-900">
                        <Info className="h-4 w-4" aria-hidden="true" />
                        <span className="hidden sm:inline">Safety</span>
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="max-w-lg">
                      <DialogHeader>
                        <DialogTitle>About MediBridge Health Assistant</DialogTitle>
                        <DialogDescription>
                          Privacy, safety screening, and clinical limitations.
                        </DialogDescription>
                      </DialogHeader>
                      <div className="space-y-3 text-xs leading-relaxed text-navy-800">
                        <div className="rounded-lg border border-border bg-slate-50 p-3">
                          <p className="font-semibold text-navy-900">Emergency Screening</p>
                          <p className="mt-1">{status.emergencyScreeningDisclosure}</p>
                        </div>
                        <div className="rounded-lg border border-border bg-slate-50 p-3">
                          <p className="font-semibold text-navy-900">AI Consent</p>
                          <p className="mt-1">{status.aiConsentDisclosure}</p>
                        </div>
                        <div className="rounded-lg border border-border bg-slate-50 p-3">
                          <p className="font-semibold text-navy-900">Data Retention</p>
                          <p className="mt-1">{status.retentionPolicy}</p>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          MediBridge provides informational healthcare guidance only — never a confirmed diagnosis or prescription.
                          Call local emergency services for severe or life-threatening symptoms.
                        </p>
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>
              </header>

              {/* Conversation messages area */}
              <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
                {!hasMessages && !messagesLoading ? (
                  <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center text-center">
                    <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-600 to-navy-800 text-white shadow-card">
                      <Bot className="h-7 w-7" aria-hidden="true" />
                    </div>
                    <h2 className="text-2xl font-bold tracking-tight text-navy-900">
                      How can I help with your health today?
                    </h2>
                    <p className="mt-2 max-w-md text-sm text-muted-foreground">
                      Describe symptoms, ask a health question, or attach a medical report PDF. I automatically coordinate the right specialists for you.
                    </p>

                    <div className="mt-7 grid w-full gap-2.5 sm:grid-cols-2">
                      {STARTER_PROMPTS.map((item) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.title}
                            type="button"
                            onClick={() => {
                              setDraft(item.prompt);
                              composerRef.current?.focus();
                            }}
                            className="group flex items-start gap-3 rounded-xl border border-border bg-white p-3.5 text-left transition-all hover:border-teal-300 hover:shadow-soft"
                          >
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700 transition-colors group-hover:bg-teal-600 group-hover:text-white">
                              <Icon className="h-4 w-4" aria-hidden="true" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-navy-900">{item.title}</p>
                              <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
                                {item.prompt}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <ServiceState
                    isLoading={messagesLoading && !optimisticUserMsg}
                    error={messagesError}
                    isEmpty={false}
                    onRetry={() => void refetchMessages()}
                    loadingRows={3}
                  >
                    <div className="mx-auto max-w-3xl space-y-5">
                      {renderedMessages.map((message, index) => {
                        if (message.role === 'USER') {
                          return <UserMessageBubble key={message.id} message={message} />;
                        }
                        const previousUser =
                          index > 0 && renderedMessages[index - 1].role === 'USER'
                            ? renderedMessages[index - 1].content
                            : undefined;
                        return (
                          <AssistantMessageBubble
                            key={message.id}
                            message={message}
                            previousUserMessage={previousUser}
                            isSending={isSending}
                            onRetryWithConsent={(text) =>
                              void sendPayload({ overrideText: text, forceConsent: true })
                            }
                          />
                        );
                      })}

                      {optimisticUserMsg && (
                        <UserMessageBubble
                          message={optimisticUserMsg}
                          optimisticFile={
                            optimisticUserMsg.fileName
                              ? {
                                  fileName: optimisticUserMsg.fileName,
                                  fileSize: optimisticUserMsg.fileSize,
                                }
                              : undefined
                          }
                        />
                      )}

                      {isSending && (
                        <div className="flex gap-3">
                          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-100 text-teal-700">
                            <Bot className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <div className="rounded-2xl rounded-tl-sm border border-border/80 bg-white px-4 py-3 shadow-soft">
                            <div className="flex items-center gap-2.5 text-xs font-medium text-navy-800">
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600" aria-hidden="true" />
                              <span>{activitySteps[activityIndex] ?? 'Preparing your response...'}</span>
                            </div>
                            {uploadProgress > 0 && uploadProgress < 100 && (
                              <div className="mt-2 w-48">
                                <Progress value={uploadProgress} className="h-1.5" />
                                <p className="mt-1 text-[10px] text-muted-foreground">
                                  Uploading PDF… {uploadProgress}%
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      <div ref={messagesEndRef} />
                    </div>
                  </ServiceState>
                )}
              </div>

              {/* Unified bottom composer */}
              <div className="border-t border-border/80 bg-white px-4 py-3 sm:px-6">
                <div className="mx-auto max-w-3xl space-y-2">
                  {(sendError || fileError) && (
                    <Alert variant="destructive" className="py-2.5">
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                      <AlertDescription className="text-xs">{sendError || fileError}</AlertDescription>
                    </Alert>
                  )}

                  <div className="rounded-2xl border border-border bg-white shadow-soft transition-colors focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-500/15">
                    {/* Attached PDF preview chip */}
                    {(attachedFile || symptomDetailsAttached) && (
                      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-3 py-2">
                        {attachedFile && (
                          <span className="inline-flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs text-teal-900">
                            <FileText className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                            <span className="max-w-[200px] truncate font-medium">{attachedFile.name}</span>
                            <span className="text-[10px] text-teal-700">
                              {formatFileSize(attachedFile.size)}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setAttachedFile(null);
                                if (fileInputRef.current) fileInputRef.current.value = '';
                              }}
                              className="rounded p-0.5 hover:bg-teal-100"
                              aria-label="Remove attached report"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </span>
                        )}
                        {symptomDetailsAttached && (
                          <span className="inline-flex items-center gap-1.5 rounded-lg border border-navy-200 bg-navy-50 px-2.5 py-1 text-xs text-navy-800">
                            <Stethoscope className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                            <span>Symptom details attached</span>
                            <button
                              type="button"
                              onClick={() => setSymptomDraft(EMPTY_SYMPTOM_DRAFT)}
                              className="rounded p-0.5 hover:bg-navy-100"
                              aria-label="Clear symptom details"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </span>
                        )}
                      </div>
                    )}

                    <Textarea
                      ref={composerRef}
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={handleComposerKeyDown}
                      rows={2}
                      maxLength={MAX_MESSAGE_CHARS + 1}
                      placeholder={
                        attachedFile
                          ? 'Add a message or symptoms to analyze with this report (optional)...'
                          : 'Ask a health question, describe symptoms, or attach a lab report PDF...'
                      }
                      disabled={isSending}
                      aria-label="Message MediBridge Health Assistant"
                      className="min-h-[58px] max-h-[180px] resize-none border-0 bg-transparent px-4 py-3 text-sm shadow-none focus-visible:ring-0"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".pdf,application/pdf"
                          className="hidden"
                          onChange={(e) => validateAndAttachFile(e.target.files?.[0])}
                          aria-label="Attach medical report PDF"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 gap-1.5 px-2.5 text-xs text-navy-700 hover:bg-slate-100 hover:text-teal-700"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={isSending}
                        >
                          <Paperclip className="h-4 w-4" aria-hidden="true" />
                          <span className="hidden sm:inline">Attach PDF</span>
                        </Button>

                        <Dialog open={symptomModalOpen} onOpenChange={setSymptomModalOpen}>
                          <DialogTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className={cn(
                                'h-8 gap-1.5 px-2.5 text-xs hover:bg-slate-100',
                                symptomDetailsAttached ? 'text-teal-700' : 'text-muted-foreground',
                              )}
                              disabled={isSending}
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                              <span className="hidden sm:inline">Details</span>
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
                            <DialogHeader>
                              <DialogTitle>Optional Symptom Details</DialogTitle>
                              <DialogDescription>
                                Share extra context (duration, severity, age, warning signs) if you'd like a structured symptom review alongside your message.
                              </DialogDescription>
                            </DialogHeader>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div className="space-y-1.5 sm:col-span-2">
                                <Label htmlFor="ha-symptoms">Main symptoms</Label>
                                <Textarea
                                  id="ha-symptoms"
                                  rows={2}
                                  value={symptomDraft.primarySymptoms}
                                  onChange={(e) => updateSymptom('primarySymptoms', e.target.value)}
                                  placeholder="e.g., Throbbing headache and mild nausea"
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label htmlFor="ha-duration">Duration</Label>
                                <Input
                                  id="ha-duration"
                                  value={symptomDraft.duration}
                                  onChange={(e) => updateSymptom('duration', e.target.value)}
                                  placeholder="e.g., 2 days"
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label htmlFor="ha-severity">Severity</Label>
                                <Select
                                  value={symptomDraft.severity}
                                  onValueChange={(v) => updateSymptom('severity', v as SymptomSeverity)}
                                >
                                  <SelectTrigger id="ha-severity">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="MILD">Mild</SelectItem>
                                    <SelectItem value="MODERATE">Moderate</SelectItem>
                                    <SelectItem value="SEVERE">Severe</SelectItem>
                                    <SelectItem value="CRITICAL">Critical</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                              <div className="space-y-1.5">
                                <Label htmlFor="ha-age">Age</Label>
                                <Input
                                  id="ha-age"
                                  type="number"
                                  min={1}
                                  max={120}
                                  value={symptomDraft.age}
                                  onChange={(e) => updateSymptom('age', e.target.value)}
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label htmlFor="ha-sex">Biological sex (optional)</Label>
                                <Input
                                  id="ha-sex"
                                  value={symptomDraft.biologicalSex}
                                  onChange={(e) => updateSymptom('biologicalSex', e.target.value)}
                                />
                              </div>
                              <div className="space-y-2 sm:col-span-2">
                                <Label className="text-xs font-semibold">Emergency warning-sign checklist</Label>
                                <div className="grid gap-2 rounded-lg border border-border bg-slate-50/70 p-3 sm:grid-cols-2">
                                  {RED_FLAGS.map((flag) => (
                                    <label
                                      key={flag.key}
                                      className="flex cursor-pointer items-start gap-2 text-xs text-navy-800"
                                    >
                                      <Checkbox
                                        checked={symptomDraft.redFlagChecklist[flag.key]}
                                        onCheckedChange={(checked) =>
                                          updateSymptom('redFlagChecklist', {
                                            ...symptomDraft.redFlagChecklist,
                                            [flag.key]: Boolean(checked),
                                          })
                                        }
                                      />
                                      <span>{flag.label}</span>
                                    </label>
                                  ))}
                                </div>
                              </div>
                            </div>
                            <div className="flex justify-end gap-2 pt-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setSymptomDraft(EMPTY_SYMPTOM_DRAFT)}
                              >
                                Clear
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => setSymptomModalOpen(false)}
                              >
                                Done
                              </Button>
                            </div>
                          </DialogContent>
                        </Dialog>

                        <label className="ml-1 flex cursor-pointer items-center gap-1.5 rounded-full border border-border/80 bg-slate-50 px-2.5 py-1 text-[11px] text-navy-700 hover:bg-slate-100">
                          <Checkbox
                            checked={consentGranted}
                            onCheckedChange={(checked) => setConsentGranted(Boolean(checked))}
                            disabled={isSending}
                            aria-label="Allow AI processing for this message"
                            className="h-3.5 w-3.5"
                          />
                          <span>Allow AI</span>
                        </label>
                      </div>

                      <div className="flex items-center gap-2">
                        {draft.length > 1000 && (
                          <span className={cn('text-[10px]', overLimit ? 'text-red-600' : 'text-muted-foreground')}>
                            {draft.length.toLocaleString()}/{MAX_MESSAGE_CHARS.toLocaleString()}
                          </span>
                        )}
                        <Button
                          type="button"
                          size="icon"
                          variant="secondary"
                          className="h-8 w-8 rounded-full"
                          onClick={() => void sendPayload()}
                          disabled={isSending || (draft.trim().length === 0 && !attachedFile) || overLimit}
                          aria-label="Send message"
                        >
                          {isSending ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <ArrowUp className="h-4 w-4" aria-hidden="true" />
                          )}
                        </Button>
                      </div>
                    </div>
                  </div>

                  <p className="text-center text-[10px] text-muted-foreground">
                    Emergency screening runs locally before AI. MediBridge AI does not provide medical diagnoses — consult a licensed clinician.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </ServiceState>
    </div>
  );
}
