import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUp,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  FileText,
  Globe,
  HelpCircle,
  History,
  Info,
  Loader2,
  Menu,
  MessageSquarePlus,
  Mic,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Square,
  Stethoscope,
  Trash2,
  UploadCloud,
  Workflow,
  X,
} from 'lucide-react';
import { assistantService } from '@/services/api/assistantService';
import { AssistantWorkflowPanel } from '@/components/common/AssistantWorkflowPanel';
import { InlineVoiceBar } from '@/components/assistant/voice/InlineVoiceBar';
import { useVoiceConversation, type VoiceSubmissionOutcome } from '@/hooks/useVoiceConversation';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { usePortalNavigation } from '@/components/layout/PortalNavContext';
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
import { useApiQuery } from '@/hooks/useApiQuery';
import {
  formatResearchToken,
  formatSafeAssistantError,
  parseDeduplicatedKnowledgeSources,
  parseResearchMetadata,
  type ParsedResearchCitation,
  type ParsedResearchMetadata,
} from '@/lib/researchEvidence';
import { cn, formatDateTime, formatFileSize } from '@/lib/utils';
import type {
  AssistantConversation,
  AssistantConversationReport,
  AssistantMessage,
  AssistantResponse,
  AssistantSendMessageRequest,
  AssistantStructuredSymptomContext,
  SymptomAssessmentInput,
  SymptomSeverity,
  WorkflowSnapshot,
} from '@/types/ai';
import type { ApiError } from '@/types/common';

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

interface PendingOptimisticUserMessage {
  id: string;
  content: string;
  fileName?: string;
  fileSize?: number;
  createdAt: string;
}

interface FailedSendAttempt {
  overrideText?: string;
  forceConsent?: boolean;
  reportId?: string;
  symptomContext?: AssistantStructuredSymptomContext;
  locale?: string;
  canRetry: boolean;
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

function asAttachedReport(structured?: Record<string, unknown> | null): {
  fileName: string;
  reportId?: string;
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
    reportId: asString(map.reportId) ?? asString(structured.reportId),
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

const VALID_SYMPTOM_SEVERITIES = new Set<SymptomSeverity>(['MILD', 'MODERATE', 'SEVERE', 'CRITICAL']);
const RED_FLAG_KEYS: Array<keyof SymptomAssessmentInput['redFlagChecklist']> = [
  'chestPainOrPressure',
  'difficultyBreathing',
  'suddenWeaknessOrNumbness',
  'severeBleeding',
  'lossOfConsciousness',
  'suicidalOrSelfHarmThoughts',
];

function asSymptomContext(
  structured?: Record<string, unknown> | null,
): AssistantStructuredSymptomContext | undefined {
  if (!structured || typeof structured !== 'object') return undefined;
  const raw = structured.symptomContext;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;

  const ctx: AssistantStructuredSymptomContext = {};
  const primarySymptoms = asString(rec.primarySymptoms);
  if (primarySymptoms) ctx.primarySymptoms = primarySymptoms;
  const duration = asString(rec.duration);
  if (duration) ctx.duration = duration;
  const severity = asString(rec.severity)?.toUpperCase();
  if (severity && VALID_SYMPTOM_SEVERITIES.has(severity as SymptomSeverity)) {
    ctx.severity = severity as SymptomSeverity;
  }
  if (typeof rec.age === 'number' && Number.isFinite(rec.age) && rec.age >= 1 && rec.age <= 120) {
    ctx.age = Math.floor(rec.age);
  }
  const biologicalSex = asString(rec.biologicalSex);
  if (biologicalSex) ctx.biologicalSex = biologicalSex;
  const existingConditions = asString(rec.existingConditions);
  if (existingConditions) ctx.existingConditions = existingConditions;
  const currentMedications = asString(rec.currentMedications);
  if (currentMedications) ctx.currentMedications = currentMedications;
  const allergies = asString(rec.allergies);
  if (allergies) ctx.allergies = allergies;

  // Preserve redFlagChecklist only when every required boolean answer is explicitly present.
  if (rec.redFlagChecklist && typeof rec.redFlagChecklist === 'object' && !Array.isArray(rec.redFlagChecklist)) {
    const checklist = rec.redFlagChecklist as Record<string, unknown>;
    if (RED_FLAG_KEYS.every((key) => typeof checklist[key] === 'boolean')) {
      ctx.redFlagChecklist = {
        chestPainOrPressure: checklist.chestPainOrPressure as boolean,
        difficultyBreathing: checklist.difficultyBreathing as boolean,
        suddenWeaknessOrNumbness: checklist.suddenWeaknessOrNumbness as boolean,
        severeBleeding: checklist.severeBleeding as boolean,
        lossOfConsciousness: checklist.lossOfConsciousness as boolean,
        suicidalOrSelfHarmThoughts: checklist.suicidalOrSelfHarmThoughts as boolean,
      };
    }
  }

  return Object.keys(ctx).length > 0 ? ctx : undefined;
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

function formatCopyText(message: AssistantMessage): string {
  const output = message.structuredOutput ?? {};
  const summary = asString(output.summary) ?? message.content;
  const research = parseResearchMetadata(output);
  const keyPoints = asStringList(output.keyPoints);
  const nextSteps = asStringList(output.nextSteps);
  const disclaimer = asString(output.disclaimer);
  const parts = [summary];
  if (research.researchAiUsed && research.researchAiAnswer && research.researchAiAnswer !== summary) {
    parts.push(`Research AI evidence summary:\n${research.researchAiAnswer}`);
  }
  if (keyPoints.length > 0) {
    parts.push(`Key points:\n${keyPoints.map((item) => `- ${item}`).join('\n')}`);
  }
  if (nextSteps.length > 0) {
    parts.push(`Suggested next steps:\n${nextSteps.map((item) => `- ${item}`).join('\n')}`);
  }
  if (research.researchDisclaimer && research.researchDisclaimer !== disclaimer) {
    parts.push(research.researchDisclaimer);
  }
  if (disclaimer) {
    parts.push(disclaimer);
  }
  return parts.join('\n\n');
}

function CitationSourceIcon({ sourceType }: { sourceType: string }) {
  if (sourceType === 'pubmed') {
    return <BookOpen className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (sourceType === 'qdrant') {
    return <Database className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (sourceType === 'web_search') {
    return <Globe className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  return <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />;
}

function ResearchCitationsSection({ citations }: { citations: ParsedResearchCitation[] }) {
  if (citations.length === 0) return null;

  return (
    <section
      aria-label="Research citations"
      data-testid="research-citations-section"
      className="mt-3 rounded-xl border border-border/80 bg-slate-50/50 p-3"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold text-navy-900">
          <BookOpen className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
          <span>Research citations ({citations.length})</span>
        </h4>
        <span className="text-[10px] text-muted-foreground">
          Verify clinical decisions with a licensed clinician
        </span>
      </div>

      <ul className="space-y-2">
        {citations.map((citation) => {
          const metaParts: string[] = [];
          if (citation.authors) metaParts.push(citation.authors);
          if (citation.journal) metaParts.push(citation.journal);
          if (citation.year) metaParts.push(citation.year);
          if (citation.documentName && citation.documentName !== citation.title) {
            metaParts.push(citation.documentName);
          }
          if (citation.pageNumber) metaParts.push(`p. ${citation.pageNumber}`);

          const provenanceBadgeClass =
            citation.sourceType === 'pubmed'
              ? 'border-teal-200 bg-teal-50 text-teal-800'
              : citation.sourceType === 'qdrant'
                ? 'border-navy-200 bg-navy-50 text-navy-800'
                : citation.isUnverifiedWeb
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-slate-200 bg-white text-slate-700';

          return (
            <li
              key={citation.key}
              data-testid={`research-citation-${citation.sourceType}`}
              className={cn(
                'rounded-lg border bg-white px-3 py-2.5 text-xs',
                citation.isUnverifiedWeb ? 'border-amber-200/90' : 'border-border/70',
              )}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                    provenanceBadgeClass,
                  )}
                >
                  <CitationSourceIcon sourceType={citation.sourceType} />
                  {citation.sourceLabel}
                </span>

                {citation.isUnverifiedWeb && (
                  <span className="rounded-full border border-amber-300 bg-amber-100/70 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                    Unverified web evidence
                  </span>
                )}

                {citation.peerReviewed === true && (
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                    Peer-reviewed
                  </span>
                )}

                {citation.peerReviewed === false && (
                  <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                    Not peer-reviewed
                  </span>
                )}

                {citation.clinicallyValidated && (
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                    Clinically validated
                  </span>
                )}
              </div>

              <p className="mt-1.5 font-medium leading-snug text-navy-900">{citation.title}</p>

              {metaParts.length > 0 && (
                <p className="mt-0.5 text-[11px] text-muted-foreground">{metaParts.join(' · ')}</p>
              )}

              {(citation.pmidUrl || citation.doiUrl || citation.url) && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                  {citation.pmid && citation.pmidUrl && (
                    <a
                      href={citation.pmidUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline"
                    >
                      PMID: {citation.pmid}
                      <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                    </a>
                  )}
                  {citation.doi && citation.doiUrl && (
                    <a
                      href={citation.doiUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline"
                    >
                      DOI: {citation.doi}
                      <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                    </a>
                  )}
                  {citation.url &&
                    citation.url !== citation.pmidUrl &&
                    citation.url !== citation.doiUrl && (
                      <a
                        href={citation.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline"
                      >
                        {citation.isUnverifiedWeb ? 'Open web source' : 'Open source'}
                        <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                      </a>
                    )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ResearchRetrievalDetails({ research }: { research: ParsedResearchMetadata }) {
  if (!research.hasRetrievalDetails) return null;

  return (
    <details
      data-testid="research-retrieval-details"
      className="mt-2.5 text-[11px] text-muted-foreground"
    >
      <summary className="cursor-pointer font-medium hover:text-navy-800">
        Research retrieval details
      </summary>
      <div className="mt-1.5 space-y-2 rounded-lg border border-border/70 bg-slate-50/70 p-2.5">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-3">
          {research.retrievalStatus && (
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wider">Retrieval</dt>
              <dd className="text-navy-800">{formatResearchToken(research.retrievalStatus)}</dd>
            </div>
          )}
          {research.externalEvidenceStatus && (
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wider">External sources</dt>
              <dd className="text-navy-800">
                {formatResearchToken(research.externalEvidenceStatus)}
              </dd>
            </div>
          )}
          {research.iterationsCompleted !== undefined && (
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wider">Iterations</dt>
              <dd className="text-navy-800">{research.iterationsCompleted}</dd>
            </div>
          )}
          {research.duplicateCount !== undefined && (
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wider">Duplicates removed</dt>
              <dd className="text-navy-800">{research.duplicateCount}</dd>
            </div>
          )}
          {research.stoppingReason && (
            <div className="col-span-2">
              <dt className="text-[10px] font-semibold uppercase tracking-wider">Stopped because</dt>
              <dd className="text-navy-800">{formatResearchToken(research.stoppingReason)}</dd>
            </div>
          )}
        </dl>

        {research.sourceStatuses.length > 0 && (
          <div className="border-t border-border/60 pt-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider">Source statuses</p>
            <ul className="mt-1 space-y-1">
              {research.sourceStatuses.map((s, idx) => (
                <li key={`${s.source}-${idx}`} className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium text-navy-800">{s.sourceLabel}:</span>
                  <span>{formatResearchToken(s.status)}</span>
                  {s.retrievedCount !== undefined && <span>({s.retrievedCount} retrieved</span>}
                  {s.addedCount !== undefined && s.retrievedCount !== undefined && (
                    <span>, {s.addedCount} added)</span>
                  )}
                  {s.retrievedCount !== undefined && s.addedCount === undefined && <span>)</span>}
                  {s.errorCode && (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-900">
                      {formatResearchToken(s.errorCode)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </details>
  );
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
  consentDisclosure,
  onRegenerate,
}: {
  message: AssistantMessage;
  previousUserMessage?: AssistantMessage;
  isSending: boolean;
  consentDisclosure?: string;
  onRegenerate: (
    text: string,
    withConsent: boolean,
    reportId?: string,
    symptomContext?: AssistantStructuredSymptomContext,
  ) => void;
}) {
  const [copied, setCopied] = useState(false);
  // Explicit per-request consent state — never preselected and never persisted.
  const [consentChecked, setConsentChecked] = useState(false);
  const [consentDeclined, setConsentDeclined] = useState(false);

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
  const isCombined = responseType === 'COMBINED_ANALYSIS';
  const isReportResponse = responseType === 'REPORT_ANALYSIS' || isCombined;
  const aiUsed = asBoolean(output.aiUsed);

  const extractedMetrics = asMetricList(output.extractedMetrics);
  const focusedMetrics = asMetricList(output.focusedMetrics);
  const unclearWarnings = asStringList(output.unclearDataWarnings);
  const research = parseResearchMetadata(output);
  const knowledgeSources = parseDeduplicatedKnowledgeSources(
    output.knowledgeSources,
    research.citations,
  );
  const fileName = asString(output.fileName);
  const reportDate = asString(output.reportDate);
  const facilityName = asString(output.labOrFacilityName);
  const analysisStatus = asString(output.analysisStatus);

  const badgeLabel = RESPONSE_BADGE_LABELS[responseType] ?? 'Health Assistant';
  const showDisclaimerLine =
    disclaimer && responseType !== 'GREETING' && responseType !== 'CONSENT_REQUIRED';
  const showResearchDisclaimer =
    research.researchDisclaimer && research.researchDisclaimer !== disclaimer;
  const showResearchFallbackNote =
    !research.researchAiUsed &&
    (research.researchAiStatus === 'UNAVAILABLE' ||
      research.researchAiStatus === 'VALIDATION_FAILED' ||
      research.researchAiStatus === 'INPUT_REJECTED');

  const prevUserText = previousUserMessage?.content;
  const prevReportId =
    asString(previousUserMessage?.structuredOutput?.reportId) ??
    asAttachedReport(previousUserMessage?.structuredOutput)?.reportId;
  const prevSymptomContext = asSymptomContext(previousUserMessage?.structuredOutput);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatCopyText(message));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in non-secure context; fail silently
    }
  };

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

      <div className="min-w-0 flex-1 space-y-1.5">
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
            {research.researchAiUsed && (
              <span className="inline-flex items-center gap-1 rounded-full bg-navy-50 px-2 py-0.5 text-[10px] font-medium text-navy-800">
                <BookOpen className="h-2.5 w-2.5" aria-hidden="true" />
                Research AI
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

          {research.researchAiUsed &&
            research.researchAiAnswer &&
            research.researchAiAnswer !== summary && (
              <section
                aria-label="Research AI evidence summary"
                data-testid="research-ai-answer"
                className="mt-3 rounded-xl border border-teal-200/80 bg-teal-50/35 p-3"
              >
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                  <BookOpen className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  <h4 className="text-xs font-semibold text-navy-900">
                    Research AI Evidence Summary
                  </h4>
                  {research.retrievalStatus && (
                    <Badge variant="outline" className="bg-white text-[10px] font-normal">
                      {formatResearchToken(research.retrievalStatus)}
                    </Badge>
                  )}
                </div>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-navy-900">
                  {research.researchAiAnswer}
                </p>
              </section>
            )}

          {showResearchFallbackNote && (
            <div
              data-testid="research-ai-fallback-note"
              className="mt-3 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700"
            >
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
              <span>
                {research.researchAiStatus === 'VALIDATION_FAILED'
                  ? 'Supplemental research output did not pass safety checks and was omitted. The standard response above is shown.'
                  : research.researchAiStatus === 'INPUT_REJECTED'
                    ? 'Supplemental external research was skipped for safety reasons. The standard response above is shown.'
                    : 'Supplemental biomedical research was temporarily unavailable. The standard response above is shown.'}
              </span>
            </div>
          )}

          {responseType === 'CONSENT_REQUIRED' && prevUserText && !isEmergency && (
            <section
              aria-label="Optional AI processing consent"
              data-testid="ai-consent-prompt"
              className="mt-3 rounded-xl border border-teal-200 bg-teal-50/40 p-3.5 text-xs text-navy-900"
            >
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="font-semibold text-navy-900">
                    Optional AI processing consent (this request only)
                  </p>
                  <p className="text-[11px] leading-relaxed text-navy-800">
                    {consentDisclosure ||
                      'Granting consent lets MediBridge send this message and relevant de-identified clinical context to the configured AI service for educational support.'}{' '}
                    Consent is optional and applies only to this single request. Declining keeps
                    ordinary non-AI features—including local emergency screening—available. Automated
                    de-identification reduces risk but cannot guarantee complete anonymization or
                    regulatory compliance.
                  </p>

                  {consentDeclined ? (
                    <p
                      data-testid="ai-consent-declined-note"
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] text-slate-700"
                    >
                      You chose not to use AI processing for this message. No external AI service
                      was called.
                    </p>
                  ) : (
                    <>
                      <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border/70 bg-white px-2.5 py-2 text-[11px] text-navy-900">
                        <Checkbox
                          checked={consentChecked}
                          onCheckedChange={(checked) => setConsentChecked(checked === true)}
                          aria-label="Confirm AI processing consent for this request only"
                        />
                        <span>
                          I understand and explicitly consent to AI processing for this request
                          only.
                        </span>
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={!consentChecked || isSending}
                          onClick={() => {
                            if (!consentChecked) return;
                            setConsentChecked(false);
                            onRegenerate(prevUserText, true, prevReportId, prevSymptomContext);
                          }}
                        >
                          Send with AI consent
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isSending}
                          onClick={() => {
                            setConsentChecked(false);
                            setConsentDeclined(true);
                          }}
                        >
                          Continue without AI
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </section>
          )}

          {responseType === 'AI_UNAVAILABLE' && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3">
              <p className="text-xs font-semibold text-amber-950">Why no AI response was produced</p>
              <p className="mt-1 text-xs text-amber-900">
                {failureReason ||
                  'The AI provider could not produce a response. No AI-generated clinical guidance was produced.'}
              </p>
              <p className="mt-2 text-[11px] text-amber-800">
                This is different from declining AI consent or disabling a capability. Local emergency screening still ran.
              </p>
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

          <ResearchCitationsSection citations={research.citations} />

          {knowledgeSources.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5">
              <span className="text-[11px] font-medium text-muted-foreground">Sources:</span>
              {knowledgeSources.map((src) => (
                <a
                  key={src.url}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors',
                    src.isUnverifiedWeb
                      ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                      : 'border-border bg-slate-50 text-teal-700 hover:border-teal-300 hover:bg-teal-50',
                  )}
                >
                  <span>{src.name}</span>
                  {src.publisher && (
                    <span className="text-[10px] opacity-75">· {src.publisher}</span>
                  )}
                  <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                </a>
              ))}
            </div>
          )}

          <ResearchRetrievalDetails research={research} />

          {limitations.length > 0 && responseType !== 'GREETING' && (
            <details className="mt-2.5 text-[11px] text-muted-foreground">
              <summary className="cursor-pointer font-medium hover:text-navy-800">
                Limitations &amp; safety notes
              </summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {limitations.map((item, idx) => (
                  <li key={`lim-${idx}`}>{item}</li>
                ))}
              </ul>
            </details>
          )}

          {showResearchDisclaimer && (
            <p
              data-testid="research-disclaimer"
              className="mt-2 rounded-lg border border-amber-200/70 bg-amber-50/40 px-2.5 py-1.5 text-[11px] text-amber-950"
            >
              {research.researchDisclaimer}
            </p>
          )}

          {showDisclaimerLine && (
            <p className="mt-2.5 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
              {disclaimer}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <span className="text-[10px] text-muted-foreground">{formatDateTime(message.createdAt)}</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-slate-100 hover:text-navy-900"
              aria-label="Copy assistant response"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                  <span className="text-emerald-700">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
            {prevUserText && (
              <button
                type="button"
                disabled={isSending}
                onClick={() =>
                  onRegenerate(prevUserText, aiUsed, prevReportId, prevSymptomContext)
                }
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-slate-100 hover:text-navy-900 disabled:pointer-events-none disabled:opacity-50"
                aria-label="Regenerate response"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Regenerate</span>
              </button>
            )}
          </div>
        </div>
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
  onDelete,
}: {
  conversation: AssistantConversation;
  selected: boolean;
  onSelect: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className={cn(
        'group flex items-center gap-1.5 rounded-xl px-2.5 py-2 transition-colors',
        selected
          ? 'bg-teal-50 text-teal-900 ring-1 ring-teal-200'
          : 'text-navy-800 hover:bg-slate-100',
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        className="min-w-0 flex-1 text-left"
      >
        <p className="truncate text-xs font-medium">{conversation.title || 'New health chat'}</p>
        {(conversation.lastMessageAt || conversation.updatedAt) && (
          <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
            {formatDateTime(conversation.lastMessageAt || conversation.updatedAt)}
          </p>
        )}
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
        className="shrink-0 rounded-lg p-1.5 text-muted-foreground opacity-70 transition-colors hover:bg-red-50 hover:text-red-700 group-hover:opacity-100"
        aria-label={`Delete conversation ${conversation.title || 'New health chat'}`}
        title="Delete chat"
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

function parseTimestampMs(value?: string | null): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function sortMessagesChronologically(items: AssistantMessage[]): AssistantMessage[] {
  if (items.length <= 1) return items;
  return items
    .map((message, index) => ({ message, index }))
    .sort((a, b) => {
      const ta = parseTimestampMs(a.message.createdAt);
      const tb = parseTimestampMs(b.message.createdAt);
      if (ta === null && tb !== null) return 1;
      if (ta !== null && tb === null) return -1;
      if (ta !== null && tb !== null && ta !== tb) return ta - tb;
      // Preserve backend turn ordering when both messages are tied to distinct runs.
      if (a.message.runId && b.message.runId && a.message.runId !== b.message.runId) {
        return a.index - b.index;
      }
      const roleA = a.message.role === 'USER' ? 0 : 1;
      const roleB = b.message.role === 'USER' ? 0 : 1;
      if (roleA !== roleB) return roleA - roleB;
      return a.index - b.index;
    })
    .map((entry) => entry.message);
}

export function MultiAgentAssistantPage() {
  const { openNavigation } = usePortalNavigation();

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
    setData: setConversations,
  } = useApiQuery(() => assistantService.listConversations(), [], assistantEnabled);

  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [creatingConversation, setCreatingConversation] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [conversationToDelete, setConversationToDelete] = useState<AssistantConversation | null>(null);
  const [deletingConversation, setDeletingConversation] = useState(false);

  const [workflowOpen, setWorkflowOpen] = useState(false);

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
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [isDragging, setIsDragging] = useState(false);

  const [symptomModalOpen, setSymptomModalOpen] = useState(false);
  const [symptomDraft, setSymptomDraft] = useState<SymptomDraft>(EMPTY_SYMPTOM_DRAFT);

  const [isSending, setIsSending] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [lastFailedSend, setLastFailedSend] = useState<FailedSendAttempt | null>(null);
  const [elapsedSendSeconds, setElapsedSendSeconds] = useState(0);
  const [optimisticUserMsg, setOptimisticUserMsg] = useState<PendingOptimisticUserMessage | null>(null);

  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [workflowSnapshot, setWorkflowSnapshot] = useState<WorkflowSnapshot | null>(null);
  const [workflowLoading, setWorkflowLoading] = useState(false);
  const [workflowError, setWorkflowError] = useState<string | null>(null);
  const [workflowLiveConnected, setWorkflowLiveConnected] = useState(false);
  const [workflowRefreshToken, setWorkflowRefreshToken] = useState(0);

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const lastScrolledConversationRef = useRef<string | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const selectedConversationIdRef = useRef<string | null>(selectedConversationId);
  const activeSendControllerRef = useRef<AbortController | null>(null);
  const previousRunIdRef = useRef<string | null>(null);
  const sendInFlightRef = useRef(false);

  useEffect(() => {
    selectedConversationIdRef.current = selectedConversationId;
  }, [selectedConversationId]);

  const selectedConversation = useMemo(
    () => (conversations ?? []).find((c) => c.id === selectedConversationId) ?? null,
    [conversations, selectedConversationId],
  );

  const filteredConversations = useMemo(() => {
    const query = historySearch.trim().toLowerCase();
    const list = conversations ?? [];
    if (!query) return list;
    return list.filter((c) => (c.title || 'New health chat').toLowerCase().includes(query));
  }, [conversations, historySearch]);

  useEffect(() => {
    if (!selectedConversationId && (conversations ?? []).length > 0) {
      setSelectedConversationId(conversations![0].id);
    }
  }, [conversations, selectedConversationId]);

  const handleMessagesScroll = useCallback(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom < 120;
  }, []);

  useEffect(() => {
    const conversationChanged = lastScrolledConversationRef.current !== selectedConversationId;
    if (conversationChanged) {
      lastScrolledConversationRef.current = selectedConversationId;
      shouldAutoScrollRef.current = true;
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
      return;
    }
    if (optimisticUserMsg) {
      shouldAutoScrollRef.current = true;
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      return;
    }
    if (shouldAutoScrollRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [selectedConversationId, messages, optimisticUserMsg, isSending]);

  // Close history drawer or mobile workflow overlay on Escape
  useEffect(() => {
    if (!historyOpen && !workflowOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (historyOpen) setHistoryOpen(false);
        else if (workflowOpen && window.innerWidth < 1024) setWorkflowOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [historyOpen, workflowOpen]);

  // Subscribe to real-time backend workflow updates via SSE, with polling fallback if stream is unavailable.
  useEffect(() => {
    if (!assistantEnabled || !selectedConversationId) {
      setWorkflowSnapshot(null);
      setWorkflowError(null);
      setWorkflowLoading(false);
      setWorkflowLiveConnected(false);
      return;
    }

    let cancelled = false;
    let pollTimer: number | undefined;
    let inFlight = false;
    const conversationAtStart = selectedConversationId;

    const loadSnapshot = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const snapshot =
          activeRunId && !isSending
            ? await assistantService.getRunWorkflow(activeRunId)
            : await assistantService.getConversationWorkflow(conversationAtStart);
        if (
          cancelled ||
          selectedConversationIdRef.current !== conversationAtStart ||
          (snapshot.conversationId && snapshot.conversationId !== conversationAtStart) ||
          (isSending &&
            previousRunIdRef.current &&
            snapshot.runId === previousRunIdRef.current)
        ) {
          return;
        }
        setWorkflowSnapshot(snapshot);
        setWorkflowError(null);
        const shouldContinuePoll = isSending || snapshot.live || snapshot.runStatus === 'RUNNING';
        if (!shouldContinuePoll && pollTimer !== undefined) {
          window.clearInterval(pollTimer);
          pollTimer = undefined;
        }
      } catch (err) {
        if (cancelled) return;
        setWorkflowError((err as ApiError).message || 'Could not load workflow details.');
      } finally {
        inFlight = false;
        if (!cancelled) setWorkflowLoading(false);
      }
    };

    const startPollingFallback = () => {
      if (cancelled || pollTimer !== undefined) return;
      void loadSnapshot();
      pollTimer = window.setInterval(() => void loadSnapshot(), 800);
    };

    setWorkflowLoading(true);
    void loadSnapshot();

    const closeStream = assistantService.streamConversationWorkflow(conversationAtStart, {
      onSnapshot: (snapshot) => {
        if (
          cancelled ||
          selectedConversationIdRef.current !== conversationAtStart ||
          (snapshot.conversationId && snapshot.conversationId !== conversationAtStart) ||
          (isSending &&
            previousRunIdRef.current &&
            snapshot.runId === previousRunIdRef.current)
        ) {
          return;
        }
        setWorkflowLiveConnected(true);
        setWorkflowSnapshot(snapshot);
        setWorkflowError(null);
        setWorkflowLoading(false);
        if (pollTimer !== undefined) {
          window.clearInterval(pollTimer);
          pollTimer = undefined;
        }
      },
      onError: () => {
        if (cancelled) return;
        setWorkflowLiveConnected(false);
        if (isSending) {
          startPollingFallback();
        }
      },
      onClose: () => {
        if (cancelled) return;
        setWorkflowLiveConnected(false);
        if (isSending) {
          startPollingFallback();
        }
      },
    });

    return () => {
      cancelled = true;
      setWorkflowLiveConnected(false);
      closeStream();
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
    };
  }, [assistantEnabled, selectedConversationId, activeRunId, isSending, workflowRefreshToken]);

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
    setSymptomDraft(EMPTY_SYMPTOM_DRAFT);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  useEffect(() => {
    if (!isSending) {
      setElapsedSendSeconds(0);
      return;
    }
    setElapsedSendSeconds(0);
    const timer = window.setInterval(() => {
      setElapsedSendSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isSending]);

  const handleNewChat = async () => {
    voice.endSession();
    setCreatingConversation(true);
    setSendError(null);
    setLastFailedSend(null);
    setFileError(null);
    try {
      const conversation = await assistantService.createConversation('New health chat');
      setActiveRunId(null);
      setWorkflowSnapshot(null);
      setSelectedConversationId(conversation.id);
      resetComposer();
      setHistoryOpen(false);
      await refetchConversations();
      composerRef.current?.focus();
    } catch (err) {
      setSendError((err as ApiError).message || 'Could not start a new conversation.');
    } finally {
      setCreatingConversation(false);
    }
  };

  const handleConfirmDeleteConversation = async () => {
    if (!conversationToDelete) return;
    setDeletingConversation(true);
    try {
      const deletedId = conversationToDelete.id;
      if (selectedConversationIdRef.current === deletedId) {
        voice.endSession();
      }
      await assistantService.deleteConversation(deletedId);
      setConversationToDelete(null);
      const remaining = (conversations ?? []).filter((c) => c.id !== deletedId);
      setConversations(remaining);
      if (selectedConversationIdRef.current === deletedId) {
        setActiveRunId(null);
        setWorkflowSnapshot(null);
        setSelectedConversationId(remaining[0]?.id ?? null);
      }
      await refetchConversations();
    } catch (err) {
      setSendError((err as ApiError).message || 'Could not delete conversation.');
      setConversationToDelete(null);
    } finally {
      setDeletingConversation(false);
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

  const sendPayload = async (options?: {
    overrideText?: string;
    forceConsent?: boolean;
    reportId?: string;
    symptomContext?: AssistantStructuredSymptomContext;
    locale?: string;
  }): Promise<VoiceSubmissionOutcome> => {
    const text = (options?.overrideText ?? draft).trim();
    const fileToSend = options?.overrideText ? null : attachedFile;
    // Never fabricate or bypass mandatory backend AI consent; only pass true when explicitly provided.
    const useConsent = Boolean(options?.forceConsent);
    // Use the explicitly passed original context on resends/retries so resetComposer()
    // cannot discard it and unrelated draft edits never bleed into another message.
    const symptomContextToSend =
      options?.symptomContext !== undefined
        ? options.symptomContext
        : !options?.overrideText && symptomDetailsAttached
          ? buildSymptomContext(symptomDraft)
          : undefined;

    if (!text && !fileToSend) {
      const message = 'Type a message or attach a PDF medical report to get started.';
      setSendError(message);
      return { ok: false, errorMessage: message };
    }
    if (text.length > MAX_MESSAGE_CHARS) {
      const message = `Message is too long (${text.length.toLocaleString()} / ${MAX_MESSAGE_CHARS.toLocaleString()} characters).`;
      setSendError(message);
      return { ok: false, errorMessage: message };
    }

    // Guard against re-entrant/duplicate submissions (rapid double clicks, repeated voice confirms,
    // or voice and text submissions racing each other).
    if (sendInFlightRef.current) {
      return {
        ok: false,
        errorMessage: 'Another message is still being processed. Please wait for it to finish.',
      };
    }
    sendInFlightRef.current = true;

    // A manual text/PDF submission ends any active voice session so the microphone cannot keep
    // listening while a typed conversation turn is in flight.
    if (!options?.overrideText && voice.state.sessionActive) {
      voice.endSession();
    }

    try {
      const conversationId = await ensureConversation();
      if (!conversationId) {
        return {
          ok: false,
          errorMessage: 'Could not start a conversation. Please try again.',
        };
      }

      const displayMessage =
        text || (fileToSend ? `Please review my uploaded medical report (${fileToSend.name}).` : '');

      const abortController = new AbortController();
      activeSendControllerRef.current = abortController;

      // Reset previous run statuses so all 6 agent cards start clean for this request.
      previousRunIdRef.current = workflowSnapshot?.runId ?? activeRunId ?? null;
      setActiveRunId(null);
      setWorkflowSnapshot(null);
      setWorkflowError(null);

      setSendError(null);
      setLastFailedSend(null);
      setFileError(null);
      setUploadProgress(0);
      setIsCancelling(false);
      setOptimisticUserMsg({
        id: `pending-${Date.now()}`,
        content: displayMessage,
        fileName: fileToSend?.name,
        fileSize: fileToSend?.size,
        createdAt: new Date().toISOString(),
      });
      setIsSending(true);

      try {
        const locale =
          options?.locale ??
          (typeof navigator !== 'undefined' ? navigator.language.slice(0, 16) : undefined);
        let response: AssistantResponse;
        if (fileToSend) {
          response = await assistantService.uploadReportAndMessage(
            conversationId,
            {
              file: fileToSend,
              message: text || undefined,
              aiConsentGranted: useConsent,
              locale,
            },
            (percent) => setUploadProgress(percent),
            abortController.signal,
          );
        } else {
          const payload: AssistantSendMessageRequest = {
            message: text,
            aiConsentGranted: useConsent,
            locale,
            reportId: options?.reportId,
          };
          if (symptomContextToSend) {
            payload.symptomContext = symptomContextToSend;
          }
          response = await assistantService.sendMessage(
            conversationId,
            payload,
            abortController.signal,
          );
        }
        const responseRunId = response.runId ?? null;
        const stillViewingConversation = selectedConversationIdRef.current === conversationId;
        if (responseRunId && stillViewingConversation) {
          setActiveRunId(responseRunId);
        }
        if (stillViewingConversation) {
          setWorkflowRefreshToken((token) => token + 1);
        }

        if (!options?.overrideText) {
          resetComposer();
        }
        if (stillViewingConversation) {
          await Promise.all([refetchMessages(), refetchConversations(), refetchConversationReports()]);
        } else {
          await refetchConversations();
        }
        return { ok: true, response };
      } catch (err) {
        const stillViewingConversation = selectedConversationIdRef.current === conversationId;
        const apiErr = err as ApiError;
        const wasAborted = abortController.signal.aborted || apiErr.status === 499;
        const safeError = wasAborted
          ? { message: 'Assistant run was cancelled.', canRetry: false }
          : formatSafeAssistantError(apiErr);
        const errorMessage = safeError.message;
        if (stillViewingConversation) {
          if (wasAborted) {
            setSendError('Assistant run was cancelled.');
            setLastFailedSend(null);
            setWorkflowRefreshToken((token) => token + 1);
            await refetchMessages();
          } else {
            setActiveRunId(null);
            setWorkflowRefreshToken((token) => token + 1);
            setSendError(errorMessage);
            setLastFailedSend(
              !fileToSend && safeError.canRetry
                ? {
                    overrideText: text,
                    forceConsent: useConsent,
                    reportId: options?.reportId,
                    symptomContext: symptomContextToSend,
                    locale: options?.locale,
                    canRetry: true,
                  }
                : null,
            );
          }
        }
        return { ok: false, aborted: wasAborted, errorMessage };
      } finally {
        if (activeSendControllerRef.current === abortController) {
          activeSendControllerRef.current = null;
        }
        previousRunIdRef.current = null;
        setIsSending(false);
        setIsCancelling(false);
        setOptimisticUserMsg(null);
        setUploadProgress(0);
        composerRef.current?.focus();
      }
    } finally {
      sendInFlightRef.current = false;
    }
  };

  const handleCancelActiveRun = useCallback(async () => {
    if (!isSending || isCancelling) return;
    setIsCancelling(true);
    const convId = selectedConversationIdRef.current;
    try {
      if (convId) {
        const snapshot = await assistantService.cancelActiveRun(convId);
        setWorkflowSnapshot(snapshot);
      }
    } catch {
      // Even if run already completed or isn't cancellable, abort client request cleanly.
    } finally {
      activeSendControllerRef.current?.abort();
    }
  }, [isSending, isCancelling]);

  // Voice messages reuse the exact same authenticated sendMessage pipeline, consent state,
  // workflow SSE and cancellation flow as typed messages — all inline inside this chat.
  const voice = useVoiceConversation({
    onSubmitMessage: (text, language) =>
      sendPayload({ overrideText: text, locale: language }),
    onCancelActiveRun: handleCancelActiveRun,
    enabled: assistantEnabled,
    continuousConversation: true,
    audioLevelEnabled: true,
  });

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

  const renderedMessages = useMemo(
    () => sortMessagesChronologically(messages ?? []),
    [messages],
  );
  const hasMessages = renderedMessages.length > 0 || Boolean(optimisticUserMsg);
  const runningAgentNames = (workflowSnapshot?.agents ?? [])
    .filter((agent) => agent.status === 'RUNNING')
    .map((agent) => agent.displayName);

  const isRunInFlight = isSending || workflowSnapshot?.live === true || workflowSnapshot?.runStatus === 'RUNNING';

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-white">
      <ServiceState
        isLoading={statusLoading}
        error={statusError}
        onRetry={() => void refetchStatus()}
        loadingRows={3}
      >
        {status && !status.enabled && (
          <div className="flex h-full flex-col">
            <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-white px-4">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 md:hidden"
                onClick={openNavigation}
                aria-label="Open dashboard navigation"
              >
                <Menu className="h-5 w-5 text-navy-800" aria-hidden="true" />
              </Button>
              <h1 className="text-sm font-semibold text-navy-900">Health Assistant</h1>
            </header>
            <div className="flex flex-1 items-center justify-center p-6">
              <Card className="max-w-xl border-amber-200 bg-amber-50/40">
                <CardContent className="py-10 text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-800">
                    <ShieldAlert className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h2 className="text-lg font-semibold text-navy-900">Health Assistant is not enabled</h2>
                  <p className="mt-2 text-sm text-navy-800">{status.featureMessage}</p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Set <code>ASSISTANT_ENABLED=true</code> in the backend environment to activate the unified Health Assistant.
                  </p>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {status && status.enabled && (
          <div className="relative flex h-full min-h-0 w-full flex-1 overflow-hidden">
            {/* Independent Left-Side Overlay Drawer: Previous Chat History */}
            {historyOpen && (
              <div
                className="fixed inset-0 z-50 flex"
                role="dialog"
                aria-modal="true"
                aria-label="Previous chat history"
              >
                <button
                  type="button"
                  className="fixed inset-0 bg-navy-950/45 backdrop-blur-[2px] transition-opacity"
                  aria-label="Close chat history"
                  onClick={() => setHistoryOpen(false)}
                />
                <aside className="relative z-10 flex h-full min-h-0 w-80 max-w-[85vw] flex-col border-r border-border bg-white shadow-elevated">
                  <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
                    <div className="flex items-center gap-2">
                      <History className="h-4 w-4 text-teal-700" aria-hidden="true" />
                      <h2 className="text-sm font-semibold text-navy-900">Previous Chats</h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setHistoryOpen(false)}
                      className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-slate-100 hover:text-navy-900"
                      aria-label="Close chat history"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="space-y-2.5 border-b border-border/70 p-3">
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
                      New Chat
                    </Button>

                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        value={historySearch}
                        onChange={(e) => setHistorySearch(e.target.value)}
                        placeholder="Search conversations..."
                        aria-label="Search previous conversations"
                        className="h-8 pl-8 text-xs"
                      />
                    </div>
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2.5">
                    <ServiceState
                      isLoading={conversationsLoading}
                      error={conversationsError}
                      isEmpty={filteredConversations.length === 0}
                      emptyIcon={MessageSquarePlus}
                      emptyTitle={historySearch.trim() ? 'No matching chats' : 'No previous chats'}
                      emptyDescription={
                        historySearch.trim()
                          ? 'Try a different search term.'
                          : 'Start a conversation to save your history here.'
                      }
                      onRetry={() => void refetchConversations()}
                      loadingRows={2}
                    >
                      <div className="space-y-1">
                        {filteredConversations.map((conversation) => (
                          <ConversationItem
                            key={conversation.id}
                            conversation={conversation}
                            selected={conversation.id === selectedConversationId}
                            onSelect={() => {
                              voice.endSession();
                              setActiveRunId(null);
                              setWorkflowSnapshot(null);
                              setSelectedConversationId(conversation.id);
                              setSendError(null);
                              setLastFailedSend(null);
                              resetComposer();
                              setHistoryOpen(false);
                            }}
                            onDelete={() => setConversationToDelete(conversation)}
                          />
                        ))}
                      </div>
                    </ServiceState>
                  </div>

                  {(conversationReports ?? []).length > 0 && (
                    <div className="shrink-0 border-t border-border/70 bg-slate-50/60 p-3">
                      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Reports in active chat
                      </p>
                      <div className="space-y-1">
                        {(conversationReports as AssistantConversationReport[]).slice(0, 4).map((rep) => (
                          <div
                            key={rep.reportId}
                            className="flex items-center gap-2 rounded-lg border border-border/60 bg-white px-2.5 py-1.5 text-[11px] text-navy-800"
                          >
                            <FileText className="h-3.5 w-3.5 shrink-0 text-teal-600" aria-hidden="true" />
                            <span className="flex-1 truncate" title={rep.fileName}>
                              {rep.fileName}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </aside>
              </div>
            )}

            {/* Main full-width chat workspace */}
            <div
              className="relative flex min-w-0 flex-1 flex-col bg-slate-50/40"
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              {isDragging && (
                <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center border-2 border-dashed border-teal-500 bg-teal-50/90 text-teal-900">
                  <UploadCloud className="h-10 w-10 text-teal-600" aria-hidden="true" />
                  <p className="mt-2 text-sm font-semibold">Drop your medical report PDF here</p>
                  <p className="text-xs text-teal-700">PDF only, up to 15 MB</p>
                </div>
              )}

              {/* Full-screen workspace top bar */}
              <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-white px-3 sm:px-5">
                <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 shrink-0 text-navy-800 hover:bg-slate-100 md:hidden"
                    onClick={openNavigation}
                    aria-label="Open navigation menu"
                    title="Open navigation menu"
                  >
                    <Menu className="h-5 w-5" aria-hidden="true" />
                  </Button>

                  <div className="flex min-w-0 items-center gap-2">
                    <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-600 to-navy-800 text-white sm:flex">
                      <Bot className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h1 className="truncate text-sm font-semibold text-navy-900 sm:text-base">
                          Health Assistant
                        </h1>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0 text-navy-700 hover:bg-teal-50 hover:text-teal-700"
                          onClick={() => {
                            setHistoryOpen(true);
                            void refetchConversations();
                          }}
                          aria-label="Open previous chats"
                          title="Previous chats"
                        >
                          <History className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                      <p className="hidden truncate text-[11px] text-muted-foreground sm:block">
                        {selectedConversation?.title && selectedConversation.title !== 'New health chat'
                          ? selectedConversation.title
                          : 'Symptoms, lab reports & health guidance'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 gap-1.5 px-2.5 text-xs text-navy-700 hover:bg-slate-100"
                    onClick={() => void handleNewChat()}
                    disabled={creatingConversation || isSending}
                  >
                    {creatingConversation ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span className="hidden md:inline">New Chat</span>
                  </Button>

                  <Dialog>
                    <DialogTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-navy-900"
                      >
                        <Info className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="hidden md:inline">Safety</span>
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

                  <Button
                    type="button"
                    variant={workflowOpen ? 'secondary' : 'outline'}
                    size="sm"
                    className={cn(
                      'h-8 gap-1.5 px-2.5 text-xs',
                      !workflowOpen && 'border-teal-200 bg-teal-50/50 text-teal-800 hover:bg-teal-50',
                    )}
                    onClick={() => setWorkflowOpen((open) => !open)}
                    aria-pressed={workflowOpen}
                    aria-label="View Workflow"
                  >
                    <Workflow className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">View Workflow</span>
                    <span className="sm:hidden">Workflow</span>
                    {isRunInFlight && (
                      <span
                        className={cn(
                          'h-1.5 w-1.5 animate-pulse rounded-full',
                          workflowOpen ? 'bg-white' : 'bg-teal-600',
                        )}
                      />
                    )}
                  </Button>
                </div>
              </header>

              {/* Independently scrollable messages area */}
              <div
                ref={messagesContainerRef}
                onScroll={handleMessagesScroll}
                className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8"
              >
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
                    <div className="mx-auto max-w-4xl space-y-5 xl:max-w-5xl">
                      {renderedMessages.map((message, index) => {
                        if (message.role === 'USER') {
                          return <UserMessageBubble key={message.id} message={message} />;
                        }
                        let previousUser: AssistantMessage | undefined;
                        for (let i = index - 1; i >= 0; i--) {
                          if (renderedMessages[i].role === 'USER') {
                            previousUser = renderedMessages[i];
                            break;
                          }
                        }
                        return (
                          <AssistantMessageBubble
                            key={message.id}
                            message={message}
                            previousUserMessage={previousUser}
                            isSending={isSending}
                            consentDisclosure={status?.aiConsentDisclosure}
                            onRegenerate={(text, withConsent, reportId, symptomContext) =>
                              void sendPayload({
                                overrideText: text,
                                forceConsent: withConsent,
                                reportId,
                                symptomContext,
                              })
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
                        <div className="flex gap-3" role="status" aria-live="polite">
                          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-100 text-teal-700">
                            <Bot className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <div className="rounded-2xl rounded-tl-sm border border-border/80 bg-white px-4 py-3 shadow-soft">
                            <div className="flex items-center gap-2.5 text-xs font-medium text-navy-800">
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600" aria-hidden="true" />
                              <span>
                                {isCancelling
                                  ? 'Cancelling run…'
                                  : runningAgentNames.length > 0
                                    ? `Running: ${runningAgentNames.join(', ')}…`
                                    : 'Evaluating request…'}
                              </span>
                            </div>
                            {!isCancelling && elapsedSendSeconds >= 10 && (
                              <p className="mt-1.5 text-[11px] text-muted-foreground">
                                Still working ({elapsedSendSeconds}s) — research queries can take up to 3 minutes. You can stop this run at any time.
                              </p>
                            )}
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

              {/* Fixed bottom message composer */}
              <div className="shrink-0 border-t border-border/80 bg-white px-4 py-3 sm:px-8">
                <div className="mx-auto max-w-4xl space-y-2 xl:max-w-5xl">
                  {(sendError || fileError) && (
                    <Alert variant="destructive" className="py-2.5">
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                      <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span>{sendError || fileError}</span>
                        {sendError && lastFailedSend?.canRetry && !isSending && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 border-red-300 bg-white px-2.5 text-[11px] font-medium text-red-800 hover:bg-red-50"
                            onClick={() =>
                              void sendPayload({
                                overrideText: lastFailedSend.overrideText,
                                forceConsent: lastFailedSend.forceConsent,
                                reportId: lastFailedSend.reportId,
                                symptomContext: lastFailedSend.symptomContext,
                                locale: lastFailedSend.locale,
                              })
                            }
                          >
                            <RefreshCw className="mr-1 h-3 w-3" aria-hidden="true" />
                            Try again
                          </Button>
                        )}
                      </AlertDescription>
                    </Alert>
                  )}

                  <div className="rounded-2xl border border-border bg-white shadow-soft transition-colors focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-500/15">
                    <InlineVoiceBar voice={voice} runningAgentNames={runningAgentNames} />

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
                      className="min-h-[56px] max-h-[180px] resize-none border-0 bg-transparent px-4 py-3 text-sm shadow-none focus-visible:ring-0"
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
                          variant={voice.state.sessionActive ? 'secondary' : 'ghost'}
                          size="sm"
                          className={cn(
                            'h-8 gap-1.5 px-2.5 text-xs',
                            voice.state.sessionActive
                              ? 'bg-teal-600 text-white hover:bg-teal-700'
                              : 'text-navy-700 hover:bg-slate-100 hover:text-teal-700',
                          )}
                          onClick={() => {
                            if (voice.state.sessionActive) {
                              voice.endSession();
                            } else {
                              void voice.startSession();
                            }
                          }}
                          aria-pressed={voice.state.sessionActive}
                          aria-label={
                            voice.state.sessionActive ? 'End voice mode' : 'Start voice mode'
                          }
                          disabled={isSending && !voice.state.sessionActive}
                        >
                          <Mic className="h-4 w-4" aria-hidden="true" />
                          <span className="hidden sm:inline">
                            {voice.state.sessionActive ? 'End voice' : 'Voice'}
                          </span>
                        </Button>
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
                              <span className="hidden sm:inline">Symptoms</span>
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
                            <DialogHeader>
                              <DialogTitle>Optional Symptom Details</DialogTitle>
                              <DialogDescription>
                                Share extra context (duration, severity, age, warning signs) if you&apos;d like a structured symptom review alongside your message.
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
                      </div>

                      <div className="flex items-center gap-2">
                        {draft.length > 1000 && (
                          <span className={cn('text-[10px]', overLimit ? 'text-red-600' : 'text-muted-foreground')}>
                            {draft.length.toLocaleString()}/{MAX_MESSAGE_CHARS.toLocaleString()}
                          </span>
                        )}
                        {isSending ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1.5 rounded-full border-red-200 bg-red-50 px-3 text-xs text-red-700 hover:bg-red-100"
                            onClick={() => void handleCancelActiveRun()}
                            disabled={isCancelling}
                            aria-label="Stop current run"
                          >
                            <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                            <span>{isCancelling ? 'Stopping' : 'Stop'}</span>
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="icon"
                            variant="secondary"
                            className="h-8 w-8 rounded-full"
                            onClick={() => void sendPayload()}
                            disabled={(draft.trim().length === 0 && !attachedFile) || overLimit}
                            aria-label="Send message"
                          >
                            <ArrowUp className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>

                  <p className="text-center text-[10px] text-muted-foreground">
                    Emergency screening runs locally before AI. MediBridge AI does not provide medical diagnoses — consult a licensed clinician.
                  </p>
                </div>
              </div>
            </div>

            {/* Desktop collapsible right-side workflow panel */}
            {workflowOpen && (
              <aside
                aria-label="Live multi-agent workflow"
                className="hidden w-80 shrink-0 border-l border-border/80 bg-slate-50/70 transition-all duration-200 lg:flex xl:w-96"
              >
                <AssistantWorkflowPanel
                  snapshot={workflowSnapshot}
                  conversationId={selectedConversationId}
                  isLoading={workflowLoading}
                  isLiveConnected={workflowLiveConnected}
                  error={workflowError}
                  onRetry={() => setWorkflowRefreshToken((token) => token + 1)}
                  onClose={() => setWorkflowOpen(false)}
                />
              </aside>
            )}

            {/* Mobile right-side overlay workflow drawer */}
            {workflowOpen && (
              <div
                className="fixed inset-0 z-50 flex justify-end lg:hidden"
                role="dialog"
                aria-modal="true"
                aria-label="Live multi-agent workflow"
              >
                <button
                  type="button"
                  className="fixed inset-0 bg-navy-950/45 backdrop-blur-[2px]"
                  aria-label="Close workflow panel"
                  onClick={() => setWorkflowOpen(false)}
                />
                <div className="relative z-10 flex h-full w-full max-w-sm flex-col bg-white shadow-elevated">
                  <AssistantWorkflowPanel
                    snapshot={workflowSnapshot}
                    conversationId={selectedConversationId}
                    isLoading={workflowLoading}
                    isLiveConnected={workflowLiveConnected}
                    error={workflowError}
                    onRetry={() => setWorkflowRefreshToken((token) => token + 1)}
                    onClose={() => setWorkflowOpen(false)}
                  />
                </div>
              </div>
            )}

            {/* Delete conversation confirmation dialog */}
            <ConfirmDialog
              open={Boolean(conversationToDelete)}
              onOpenChange={(open) => {
                if (!open && !deletingConversation) setConversationToDelete(null);
              }}
              title="Delete conversation?"
              description={`This will permanently delete "${conversationToDelete?.title || 'New health chat'}" and its assistant messages.`}
              confirmLabel="Delete"
              variant="destructive"
              isLoading={deletingConversation}
              onConfirm={() => void handleConfirmDeleteConversation()}
            />
          </div>
        )}
      </ServiceState>
    </div>
  );
}
