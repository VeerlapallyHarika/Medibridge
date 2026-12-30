export type SymptomSeverity = 'MILD' | 'MODERATE' | 'SEVERE' | 'CRITICAL';

export type UrgencyLevel = 'SELF_CARE_MONITOR' | 'ROUTINE_CARE' | 'PROMPT_CARE' | 'URGENT_CARE' | 'EMERGENCY';

export interface SymptomAssessmentInput {
  primarySymptoms: string;
  duration: string;
  severity: SymptomSeverity;
  age: number;
  biologicalSex?: string;
  existingConditions?: string;
  currentMedications?: string;
  allergies?: string;
  redFlagChecklist: {
    chestPainOrPressure: boolean;
    difficultyBreathing: boolean;
    suddenWeaknessOrNumbness: boolean;
    severeBleeding: boolean;
    lossOfConsciousness: boolean;
    suicidalOrSelfHarmThoughts: boolean;
  };
  aiProcessingConsentGranted: boolean;
}

export type ReportAnalysisStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'PARTIAL_EXTRACTION'
  | 'FAILED';

export type MetricFlag = 'NORMAL' | 'LOW' | 'HIGH' | 'CRITICAL' | 'UNCLEAR';

export interface ExtractedReportMetric {
  id: string;
  parameterName: string;
  value: string;
  unit?: string;
  referenceRange?: string;
  flag: MetricFlag;
  plainLanguageNote?: string;
}

export interface ReportFindingExplanation {
  title: string;
  explanation: string;
  relatedMetrics?: string[];
  attentionRequired: boolean;
}

export interface MedicalReport {
  id: string;
  patientId: string;
  fileName: string;
  fileSizeBytes: number;
  reportType?: string;
  labOrFacilityName?: string;
  reportDate?: string;
  uploadedAt: string;
  analysisStatus: ReportAnalysisStatus;
  summary?: string;
  extractedMetrics: ExtractedReportMetric[];
  findings: ReportFindingExplanation[];
  unclearDataWarnings: string[];
  recommendedQuestionsForDoctor?: string[];
  disclaimer?: string;
}

// ---------------------------------------------------------------------------
// Multi-agent assistant (Phase 1)
// ---------------------------------------------------------------------------

export type AssistantResponseType =
  | 'GREETING'
  | 'EMERGENCY_ESCALATION'
  | 'CONSENT_REQUIRED'
  | 'CLARIFICATION'
  | 'SYMPTOM_ASSESSMENT'
  | 'REPORT_ANALYSIS'
  | 'COMBINED_ANALYSIS'
  | 'GENERAL_GUIDANCE'
  | 'AI_UNAVAILABLE'
  | 'CAPABILITY_DISABLED'
  | 'OUT_OF_SCOPE';

export type AssistantRunStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'COMPLETED'
  | 'PARTIAL'
  | 'FAILED'
  | 'BLOCKED'
  | 'CANCELLED';

export interface AssistantStatus {
  enabled: boolean;
  featureMessage: string;
  retentionDays: number;
  retentionPolicy: string;
  emergencyScreeningDisclosure: string;
  aiConsentDisclosure: string;
  symptomCapabilityEnabled: boolean;
  generalGuidanceCapabilityEnabled: boolean;
  reportAnalysisCapabilityEnabled?: boolean;
  knowledgeRetrievalCapabilityEnabled?: boolean;
  explainabilityCapabilityEnabled?: boolean;
}

export interface AssistantConversation {
  id: string;
  title?: string | null;
  status: string;
  lastMessageAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantStructuredSymptomContext {
  primarySymptoms?: string;
  duration?: string;
  severity?: SymptomSeverity;
  age?: number;
  biologicalSex?: string;
  existingConditions?: string;
  currentMedications?: string;
  allergies?: string;
  redFlagChecklist?: SymptomAssessmentInput['redFlagChecklist'];
}

export type ResearchSourceType = 'pubmed' | 'qdrant' | 'web_search' | (string & {});

export interface ResearchCitation {
  evidenceId?: string | null;
  sourceType?: ResearchSourceType | null;
  sourceName?: string | null;
  title?: string | null;
  authors?: string[] | string | null;
  pmid?: string | null;
  doi?: string | null;
  url?: string | null;
  documentName?: string | null;
  pageNumber?: number | null;
  publicationDate?: string | null;
  journal?: string | null;
  peerReviewed?: boolean | null;
  clinicallyValidated?: boolean | null;
}

export interface ResearchSourceStatus {
  source?: string | null;
  status?: string | null;
  retrievedCount?: number | null;
  addedCount?: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

export interface ResearchAiStructuredOutput {
  researchAiUsed?: boolean | null;
  researchAiStatus?: string | null;
  researchAiAnswer?: string | null;
  citations?: ResearchCitation[] | null;
  evidence?: Array<Record<string, unknown>> | null;
  evidenceBySource?: Record<string, Array<Record<string, unknown>>> | null;
  retrievalStatus?: string | null;
  externalEvidenceStatus?: string | null;
  sourceStatuses?: ResearchSourceStatus[] | null;
  iterationsCompleted?: number | null;
  duplicateCount?: number | null;
  stoppingReason?: string | null;
  retrievalMetadata?: Record<string, unknown> | null;
  researchDisclaimer?: string | null;
  limitations?: string[] | null;
}

export interface AssistantMessage {
  id: string;
  runId?: string | null;
  role: 'USER' | 'ASSISTANT' | string;
  content: string;
  contentFormat?: string | null;
  structuredOutput?: (Record<string, unknown> & ResearchAiStructuredOutput) | null;
  createdAt: string;
}

export interface AssistantSendMessageRequest {
  message: string;
  aiConsentGranted: boolean;
  locale?: string;
  symptomContext?: AssistantStructuredSymptomContext;
  reportId?: string;
}

export interface AssistantConversationReport {
  reportId: string;
  fileName: string;
  reportType?: string | null;
  reportDate?: string | null;
  labOrFacilityName?: string | null;
  analysisStatus: ReportAnalysisStatus | string;
  extractedMetricCount: number;
  uploadedAt?: string | null;
}

export interface AssistantResponse {
  conversationId: string;
  runId: string;
  runStatus: AssistantRunStatus | string;
  message: AssistantMessage;
  responseType: AssistantResponseType | string;
  urgencyLevel: UrgencyLevel | string;
  emergencyAlertTriggered: boolean;
  aiConsentGranted: boolean;
  llmUsed: boolean;
  model?: string | null;
  selectedAgents: string[];
  executedAgents: string[];
  routingReasons: string[];
  summary: string;
  keyPoints: string[];
  limitations: string[];
  nextSteps: string[];
  questionsForDoctor: string[];
  recommendedSpecialties: string[];
  emergencyGuidance?: string | null;
  structuredOutput: Record<string, unknown> & ResearchAiStructuredOutput;
  disclaimer: string;
  retentionDays: number;
  createdAt: string;
}

export type WorkflowAgentStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'COMPLETED'
  | 'PARTIAL'
  | 'FAILED'
  | 'BLOCKED'
  | 'SKIPPED'
  | 'CANCELLED';

export interface WorkflowAgentExecution {
  agent: string;
  displayName: string;
  description: string;
  status: WorkflowAgentStatus;
  selected: boolean;
  stage: number;
  parallelGroup?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  durationMs?: number | null;
  summary?: string | null;
  routingReason?: string | null;
  limitations: string[];
  safetyFlags: string[];
  evidence: string[];
  uncertainties: string[];
}

export interface WorkflowSnapshot {
  conversationId: string;
  runId?: string | null;
  runStatus?: string | null;
  available: boolean;
  live: boolean;
  detailsUnavailable: boolean;
  emergencyEscalation: boolean;
  responseType?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  totalDurationMs?: number | null;
  errorCode?: string | null;
  parallelGroup?: string | null;
  routingReasons: string[];
  agents: WorkflowAgentExecution[];
}
