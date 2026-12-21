import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  HelpCircle,
  Info,
  Loader2,
  MessageSquarePlus,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Stethoscope,
} from 'lucide-react';
import { assistantService } from '@/services/api/assistantService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type {
  AssistantConversation,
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { formatDateTime } from '@/lib/utils';

const MAX_MESSAGE_CHARS = 20000;

const RESPONSE_TYPE_LABELS: Record<string, string> = {
  EMERGENCY_ESCALATION: 'Emergency safety escalation',
  CONSENT_REQUIRED: 'Consent required',
  CLARIFICATION: 'More information needed',
  SYMPTOM_ASSESSMENT: 'Symptom assessment guidance',
  REPORT_ANALYSIS: 'Medical report analysis',
  GENERAL_GUIDANCE: 'General health education',
  AI_UNAVAILABLE: 'Assistant temporarily unavailable',
  CAPABILITY_DISABLED: 'Assistant capability disabled',
  OUT_OF_SCOPE: 'Outside enabled assistant capabilities',
};

const SUGGESTION_PROMPTS = [
  'Understand my symptoms',
  'Explain a health topic',
  'Help me understand my medical report',
  'Find the right specialist',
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

function GuidanceList({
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
    <div className="rounded-lg border border-border/80 bg-white p-3">
      <h4 className="text-xs font-semibold text-navy-900">{title}</h4>
      <ul className="mt-2 space-y-1.5 text-xs text-navy-800">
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

function AssistantMessageCard({ message }: { message: AssistantMessage }) {
  const output = message.structuredOutput ?? {};
  const responseType = asString(output.responseType) ?? 'ASSISTANT_MESSAGE';
  const urgencyLevel = asString(output.urgencyLevel);
  const summary = asString(output.summary) ?? message.content;
  const keyPoints = asStringList(output.keyPoints);
  const limitations = asStringList(output.limitations);
  const nextSteps = asStringList(output.nextSteps);
  const questionsForDoctor = asStringList(output.questionsForDoctor);
  const recommendedSpecialties = asStringList(output.recommendedSpecialties);
  const emergencyGuidance = asString(output.emergencyGuidance);
  const disclaimer = asString(output.disclaimer);
  const retentionNote = asString(output.retentionNote);
  const failureReason = asString(output.reason);
  const isEmergency = responseType === 'EMERGENCY_ESCALATION' || asBoolean(output.emergencyAlertTriggered);
  const aiUsed = asBoolean(output.aiUsed);
  const screeningType = asString(output.screeningType);
  const label = RESPONSE_TYPE_LABELS[responseType] ?? responseType.replace(/_/g, ' ');

  return (
    <div className="flex gap-3">
      <div
        className={`mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
          isEmergency ? 'bg-red-100 text-red-700' : 'bg-teal-100 text-teal-700'
        }`}
        aria-hidden="true"
      >
        {isEmergency ? <ShieldAlert className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
      </div>

      <div className="min-w-0 max-w-[92%] space-y-3">
        <div className="rounded-2xl rounded-tl-sm border border-border bg-white px-4 py-3 shadow-soft">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-navy-900">{label}</span>
            {urgencyLevel && <StatusBadge status={urgencyLevel} />}
            <Badge variant={aiUsed ? 'info' : 'secondary'}>{aiUsed ? 'AI-assisted' : 'Local screening only'}</Badge>
            {screeningType === 'DETERMINISTIC_LOCAL_RULES' && <Badge variant="outline">Deterministic rules</Badge>}
          </div>

          {isEmergency && (
            <Alert variant="destructive" className="mb-3">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <AlertTitle>Immediate emergency care recommended</AlertTitle>
              <AlertDescription>
                {emergencyGuidance || summary}
                <span className="mt-2 block text-xs">
                  This decision was made by local deterministic rules before any AI processing. It cannot be downgraded by an
                  AI model.
                </span>
              </AlertDescription>
            </Alert>
          )}

          <p className="whitespace-pre-wrap text-sm leading-relaxed text-navy-900">{summary}</p>

          {responseType === 'AI_UNAVAILABLE' && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3">
              <p className="text-xs font-semibold text-amber-950">Why no AI response was produced</p>
              <p className="mt-1 text-xs text-amber-900">
                {failureReason || 'The AI provider could not produce a response. No AI-generated clinical guidance was produced.'}
              </p>
              <p className="mt-2 text-[11px] text-amber-800">
                This is different from declining AI consent or disabling a capability. Local emergency screening still ran.
              </p>
            </div>
          )}

          {(keyPoints.length > 0 || nextSteps.length > 0 || questionsForDoctor.length > 0) && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <GuidanceList title="Key points" items={keyPoints} icon={Sparkles} />
              <GuidanceList title="Next steps" items={nextSteps} icon={CheckCircle2} />
              <GuidanceList title="Questions for a clinician" items={questionsForDoctor} icon={HelpCircle} />
            </div>
          )}

          {limitations.length > 0 && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3">
              <p className="text-xs font-semibold text-amber-950">Limitations / uncertainty</p>
              <ul className="mt-1.5 space-y-1 text-xs text-amber-900">
                {limitations.map((item, index) => (
                  <li key={`limitation-${index}`}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {recommendedSpecialties.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-muted-foreground">Relevant specialties:</span>
              {recommendedSpecialties.map((specialty) => (
                <Badge key={specialty} variant="secondary">
                  {specialty}
                </Badge>
              ))}
            </div>
          )}

          {disclaimer && <p className="mt-3 rounded-md bg-navy-50 px-3 py-2 text-[11px] text-navy-700">{disclaimer}</p>}
          {retentionNote && <p className="mt-2 text-[11px] text-muted-foreground">{retentionNote}</p>}
        </div>
        <p className="px-1 text-[10px] text-muted-foreground">{formatDateTime(message.createdAt)}</p>
      </div>
    </div>
  );
}

function UserMessageCard({ message }: { message: AssistantMessage }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%]">
        <div className="rounded-2xl rounded-br-sm bg-navy-900 px-4 py-3 text-sm text-white shadow-soft">
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>
        <p className="mt-1 pr-1 text-right text-[10px] text-muted-foreground">{formatDateTime(message.createdAt)}</p>
      </div>
    </div>
  );
}

function ConversationButton({
  conversation,
  selected,
  onSelect,
}: {
  conversation: AssistantConversation;
  selected: boolean;
  onSelect: () => void;
}) {
  const timestamp = conversation.lastMessageAt || conversation.updatedAt;
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full rounded-lg border p-3 text-left transition-colors ${
        selected ? 'border-teal-500 bg-teal-50/60' : 'border-border bg-white hover:bg-muted/40'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-semibold text-navy-900">{conversation.title || 'Assistant conversation'}</span>
        {timestamp && <span className="shrink-0 text-[10px] text-muted-foreground">{formatDateTime(timestamp)}</span>}
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">
        {conversation.status === 'ACTIVE' ? 'Active conversation' : conversation.status}
      </p>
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
  const [conversationError, setConversationError] = useState<string | null>(null);
  const [showDisclaimer, setShowDisclaimer] = useState(false);

  const {
    data: messages,
    isLoading: messagesLoading,
    error: messagesError,
    refetch: refetchMessages,
  } = useApiQuery(
    () => (selectedConversationId ? assistantService.listMessages(selectedConversationId) : Promise.resolve([])),
    [selectedConversationId],
    assistantEnabled && Boolean(selectedConversationId),
  );

  const [draft, setDraft] = useState('');
  const [consentGranted, setConsentGranted] = useState(false);
  const [includeSymptomDetails, setIncludeSymptomDetails] = useState(false);
  const [symptomDraft, setSymptomDraft] = useState<SymptomDraft>(EMPTY_SYMPTOM_DRAFT);
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const selectedConversation = useMemo(
    () => (conversations ?? []).find((conversation) => conversation.id === selectedConversationId) ?? null,
    [conversations, selectedConversationId],
  );

  useEffect(() => {
    if (!selectedConversationId && (conversations ?? []).length > 0) {
      setSelectedConversationId(conversations![0].id);
    }
  }, [conversations, selectedConversationId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isSending]);

  const retentionDays = status?.retentionDays ?? 0;
  const overLimit = draft.length > MAX_MESSAGE_CHARS;

  const handleCreateConversation = async () => {
    setCreatingConversation(true);
    setConversationError(null);
    try {
      const conversation = await assistantService.createConversation('New assistant conversation');
      setSelectedConversationId(conversation.id);
      setDraft('');
      setConsentGranted(false);
      setSendError(null);
      setSymptomDraft(EMPTY_SYMPTOM_DRAFT);
      setIncludeSymptomDetails(false);
      await refetchConversations();
    } catch (err) {
      setConversationError((err as ApiError).message || 'Could not start a conversation.');
    } finally {
      setCreatingConversation(false);
    }
  };

  const ensureConversation = async (): Promise<string | null> => {
    if (selectedConversationId) return selectedConversationId;
    try {
      const conversation = await assistantService.createConversation('New assistant conversation');
      setSelectedConversationId(conversation.id);
      await refetchConversations();
      return conversation.id;
    } catch (err) {
      setConversationError((err as ApiError).message || 'Could not start a conversation.');
      return null;
    }
  };

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      setSendError('Enter a message before sending.');
      return;
    }
    if (trimmed.length > MAX_MESSAGE_CHARS) {
      setSendError(`Message is too long (${trimmed.length.toLocaleString()} / ${MAX_MESSAGE_CHARS.toLocaleString()} characters).`);
      return;
    }

    const conversationId = await ensureConversation();
    if (!conversationId) return;

    const payload: AssistantSendMessageRequest = {
      message: trimmed,
      aiConsentGranted: consentGranted,
      locale: typeof navigator !== 'undefined' ? navigator.language.slice(0, 16) : undefined,
    };
    if (includeSymptomDetails) {
      payload.symptomContext = buildSymptomContext(symptomDraft);
    }

    setIsSending(true);
    setSendError(null);
    try {
      await assistantService.sendMessage(conversationId, payload);
      setDraft('');
      setConsentGranted(false);
      setSymptomDraft(EMPTY_SYMPTOM_DRAFT);
      setIncludeSymptomDetails(false);
      await refetchMessages();
      await refetchConversations();
    } catch (err) {
      setSendError((err as ApiError).message || 'The assistant could not complete this request.');
    } finally {
      setIsSending(false);
      composerRef.current?.focus();
    }
  };

  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (!isSending) void handleSend();
    }
  };

  const updateSymptom = <K extends keyof SymptomDraft>(key: K, value: SymptomDraft[K]) => {
    setSymptomDraft((current) => ({ ...current, [key]: value }));
  };

  const handleSuggestion = (prompt: string) => {
    setDraft(prompt);
    composerRef.current?.focus();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 border-b border-border/80 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Patient Portal</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-navy-900">MediBridge Assistant</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Chat-first health guidance with local emergency screening before any AI processing.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setShowDisclaimer((v) => !v)} aria-expanded={showDisclaimer}>
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            Clinical disclaimer
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showDisclaimer ? 'rotate-180' : ''}`} aria-hidden="true" />
          </Button>

          {status?.enabled && (
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <Info className="h-4 w-4" aria-hidden="true" />
                  About MediBridge AI
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl">
                <DialogHeader>
                  <DialogTitle>About MediBridge AI</DialogTitle>
                  <DialogDescription>
                    Important safety, consent, purpose, and retention information for this assistant.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 text-sm text-navy-800">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-teal-800">Local emergency screening</h3>
                    <p className="mt-1 text-xs leading-relaxed">{status.emergencyScreeningDisclosure}</p>
                  </div>
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-teal-800">AI consent and purpose</h3>
                    <p className="mt-1 text-xs leading-relaxed">{status.aiConsentDisclosure}</p>
                    <p className="mt-1 text-xs leading-relaxed">
                      Purpose: general health education and care navigation. Not a diagnosis, prescription, or treatment plan.
                    </p>
                  </div>
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-teal-800">Retention</h3>
                    <p className="mt-1 text-xs leading-relaxed">{status.retentionPolicy}</p>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
          )}

          {assistantEnabled && (
            <Button variant="secondary" size="sm" onClick={() => void handleCreateConversation()} disabled={creatingConversation}>
              {creatingConversation ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
              New conversation
            </Button>
          )}
        </div>
      </div>

      {showDisclaimer && (
        <Alert variant="info" className="border-navy-200 bg-navy-50/60">
          <ShieldAlert className="h-4 w-4 text-navy-700" aria-hidden="true" />
          <AlertTitle className="text-navy-900">Clinical disclaimer</AlertTitle>
          <AlertDescription className="text-navy-700">
            MediBridge AI provides informational guidance and navigation support only. It is not a medical diagnosis,
            prescription, or substitute for a licensed clinician. If you may be experiencing a medical emergency, contact local
            emergency services immediately.
          </AlertDescription>
        </Alert>
      )}

      <ServiceState isLoading={statusLoading} error={statusError} onRetry={() => void refetchStatus()} loadingRows={1}>
        {status && !status.enabled && (
          <Card className="border-amber-200 bg-amber-50/40">
            <CardContent className="py-8">
              <div className="mx-auto max-w-2xl text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-800">
                  <ShieldAlert className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="text-lg font-semibold text-navy-900">Health Assistant is not enabled</h2>
                <p className="mt-2 text-sm text-navy-800">{status.featureMessage}</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  No mock or fabricated assistant responses are shown. Existing symptom assessment, report analysis, hospital and
                  doctor discovery, and appointment workflows remain available.
                </p>
                <div className="mt-5 grid gap-3 text-left sm:grid-cols-2">
                  <div className="rounded-lg border border-amber-200 bg-white/70 p-3">
                    <p className="text-xs font-semibold text-navy-900">Emergency screening</p>
                    <p className="mt-1 text-xs text-muted-foreground">{status.emergencyScreeningDisclosure}</p>
                  </div>
                  <div className="rounded-lg border border-amber-200 bg-white/70 p-3">
                    <p className="text-xs font-semibold text-navy-900">Consent and retention</p>
                    <p className="mt-1 text-xs text-muted-foreground">{status.aiConsentDisclosure}</p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {status && status.enabled && (
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="lg:col-span-3">
              <Card className="h-full">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm">Conversations</CardTitle>
                  <CardDescription>Your private assistant history.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {conversationError && (
                    <Alert variant="destructive">
                      <AlertTitle>Conversation error</AlertTitle>
                      <AlertDescription>{conversationError}</AlertDescription>
                    </Alert>
                  )}
                  <ServiceState
                    isLoading={conversationsLoading}
                    error={conversationsError}
                    isEmpty={(conversations ?? []).length === 0}
                    emptyIcon={MessageSquarePlus}
                    emptyTitle="No conversations"
                    emptyDescription="Start a new conversation when you're ready."
                    onRetry={() => void refetchConversations()}
                    loadingRows={2}
                  >
                    <div className="space-y-2">
                      {(conversations ?? []).map((conversation) => (
                        <ConversationButton
                          key={conversation.id}
                          conversation={conversation}
                          selected={conversation.id === selectedConversationId}
                          onSelect={() => {
                            setSelectedConversationId(conversation.id);
                            setSendError(null);
                            setDraft('');
                            setConsentGranted(false);
                            setSymptomDraft(EMPTY_SYMPTOM_DRAFT);
                            setIncludeSymptomDetails(false);
                          }}
                        />
                      ))}
                    </div>
                  </ServiceState>
                </CardContent>
              </Card>
            </div>

            <div className="lg:col-span-9">
              <Card className="flex min-h-[72vh] flex-col overflow-hidden">
                <div className="border-b border-border/70 px-4 py-3 sm:px-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-navy-900">{selectedConversation?.title || 'New conversation'}</h2>
                      <p className="text-xs text-muted-foreground">
                        Local screening runs first. AI is used only when you give consent for that request.
                      </p>
                    </div>
                    {selectedConversation && (
                      <Badge variant="outline" className="text-[10px]">
                        {selectedConversation.status}
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto bg-slate-50/40 px-4 py-5 sm:px-5">
                  {!selectedConversationId && (messages ?? []).length === 0 ? (
                    <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center py-10 text-center">
                      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-teal-100 text-teal-700">
                        <Bot className="h-6 w-6" aria-hidden="true" />
                      </div>
                      <h2 className="text-2xl font-semibold tracking-tight text-navy-900">How can I help you today?</h2>
                      <p className="mt-2 max-w-lg text-sm text-muted-foreground">
                        Ask a health question or describe symptoms. You can optionally include structured symptom details before sending.
                      </p>
                      <div className="mt-6 grid w-full gap-2 sm:grid-cols-2">
                        {SUGGESTION_PROMPTS.map((prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            onClick={() => handleSuggestion(prompt)}
                            className="rounded-xl border border-border bg-white px-4 py-3 text-left text-sm text-navy-800 transition-colors hover:border-teal-300 hover:bg-teal-50/40"
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <ServiceState
                      isLoading={messagesLoading}
                      error={messagesError}
                      isEmpty={(messages ?? []).length === 0}
                      emptyIcon={MessageSquarePlus}
                      emptyTitle="Start the conversation"
                      emptyDescription="Your messages and assistant responses will appear here."
                      onRetry={() => void refetchMessages()}
                      loadingRows={2}
                    >
                      <div className="mx-auto max-w-3xl space-y-5">
                        {(messages ?? []).map((message) =>
                          message.role === 'USER' ? (
                            <UserMessageCard key={message.id} message={message} />
                          ) : (
                            <AssistantMessageCard key={message.id} message={message} />
                          ),
                        )}
                        {isSending && (
                          <div className="flex gap-3">
                            <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-100 text-teal-700">
                              <Bot className="h-4 w-4" aria-hidden="true" />
                            </div>
                            <div className="rounded-2xl rounded-tl-sm border border-border bg-white px-4 py-3 text-sm text-muted-foreground shadow-soft">
                              <span className="inline-flex items-center gap-2">
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                Reviewing your message...
                              </span>
                            </div>
                          </div>
                        )}
                        <div ref={messagesEndRef} />
                      </div>
                    </ServiceState>
                  )}
                </div>

                <div className="border-t border-border bg-white p-3 sm:p-4">
                  <div className="mx-auto max-w-3xl space-y-3">
                    {sendError && (
                      <Alert variant="destructive">
                        <AlertTitle>Message not sent</AlertTitle>
                        <AlertDescription>{sendError}</AlertDescription>
                      </Alert>
                    )}

                    <div className="rounded-2xl border border-border bg-white shadow-soft focus-within:border-teal-400 focus-within:ring-1 focus-within:ring-teal-400">
                      <Textarea
                        ref={composerRef}
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={handleComposerKeyDown}
                        rows={3}
                        maxLength={MAX_MESSAGE_CHARS + 1}
                        placeholder="Message MediBridge Assistant..."
                        disabled={isSending}
                        aria-label="Message to MediBridge Assistant"
                        className="min-h-[96px] resize-none border-0 bg-transparent px-4 py-3 shadow-none focus-visible:ring-0"
                      />
                      <div className="flex flex-col gap-3 border-t border-border/70 px-3 py-2 sm:flex-row sm:items-end sm:justify-between">
                        <div className="space-y-2">
                          <label className="flex cursor-pointer items-start gap-2 text-xs text-navy-800">
                            <Checkbox
                              checked={consentGranted}
                              onCheckedChange={(checked) => setConsentGranted(Boolean(checked))}
                              disabled={isSending}
                              aria-label="Consent to AI processing for this request"
                            />
                            <span>
                              <span className="font-medium">I consent to AI processing for this request.</span>{' '}
                              <span className="text-muted-foreground">
                                Local emergency screening runs first. If consent is not given, no message is sent to an AI model.
                              </span>
                            </span>
                          </label>
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                              <Checkbox
                                checked={includeSymptomDetails}
                                onCheckedChange={(checked) => setIncludeSymptomDetails(Boolean(checked))}
                                disabled={isSending}
                              />
                              Add symptom details (optional)
                            </label>
                            <span className={`text-[11px] ${overLimit ? 'text-red-600' : 'text-muted-foreground'}`}>
                              {draft.length.toLocaleString()}/{MAX_MESSAGE_CHARS.toLocaleString()}
                            </span>
                          </div>
                        </div>

                        <Button
                          variant="secondary"
                          onClick={() => void handleSend()}
                          disabled={isSending || draft.trim().length === 0 || overLimit}
                          className="sm:self-end"
                        >
                          {isSending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                          Send
                        </Button>
                      </div>
                    </div>

                    {includeSymptomDetails && (
                      <div className="rounded-xl border border-border bg-slate-50/60 p-4">
                        <div className="mb-3 flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-medium text-navy-900">Structured symptom details</p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              Optional. If you include symptom details, missing required values will trigger a clarification request (no values are invented).
                            </p>
                          </div>
                          <Stethoscope className="h-4 w-4 text-teal-700" aria-hidden="true" />
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="space-y-1.5 sm:col-span-2">
                            <Label htmlFor="assistant-primary-symptoms">Main symptoms</Label>
                            <Textarea
                              id="assistant-primary-symptoms"
                              rows={2}
                              value={symptomDraft.primarySymptoms}
                              onChange={(event) => updateSymptom('primarySymptoms', event.target.value)}
                              placeholder="Describe location, triggers, and how symptoms feel..."
                              disabled={isSending}
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor="assistant-duration">Duration</Label>
                            <Input id="assistant-duration" value={symptomDraft.duration} onChange={(event) => updateSymptom('duration', event.target.value)} placeholder="e.g., 3 days" disabled={isSending} />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor="assistant-severity">Severity</Label>
                            <Select value={symptomDraft.severity} onValueChange={(value) => updateSymptom('severity', value as SymptomSeverity)} disabled={isSending}>
                              <SelectTrigger id="assistant-severity"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="MILD">Mild</SelectItem>
                                <SelectItem value="MODERATE">Moderate</SelectItem>
                                <SelectItem value="SEVERE">Severe</SelectItem>
                                <SelectItem value="CRITICAL">Critical</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor="assistant-age">Age</Label>
                            <Input id="assistant-age" type="number" min={1} max={120} value={symptomDraft.age} onChange={(event) => updateSymptom('age', event.target.value)} disabled={isSending} />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor="assistant-sex">Biological sex (optional)</Label>
                            <Input id="assistant-sex" value={symptomDraft.biologicalSex} onChange={(event) => updateSymptom('biologicalSex', event.target.value)} disabled={isSending} />
                          </div>
                        </div>

                        <details className="mt-3 rounded-lg border border-border bg-white p-3">
                          <summary className="cursor-pointer text-xs font-medium text-navy-900">Emergency warning signs (optional checklist)</summary>
                          <div className="mt-3 grid gap-2 sm:grid-cols-2">
                            {RED_FLAGS.map((flag) => (
                              <label key={flag.key} className="flex cursor-pointer items-start gap-2 text-xs text-navy-800">
                                <Checkbox
                                  checked={symptomDraft.redFlagChecklist[flag.key]}
                                  onCheckedChange={(checked) =>
                                    updateSymptom('redFlagChecklist', {
                                      ...symptomDraft.redFlagChecklist,
                                      [flag.key]: Boolean(checked),
                                    })
                                  }
                                  disabled={isSending}
                                />
                                <span>{flag.label}</span>
                              </label>
                            ))}
                          </div>
                        </details>
                      </div>
                    )}

                    <p className="text-[11px] text-muted-foreground">
                      Retention: conversations and structured outputs are stored for {retentionDays || 'the configured'} days. Emergency screening is local and deterministic.
                    </p>
                  </div>
                </div>
              </Card>
            </div>
          </div>
        )}
      </ServiceState>
    </div>
  );
}
