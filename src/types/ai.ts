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

export interface SymptomReasoningFactor {
  factor: string;
  impact: 'SUPPORTING' | 'CONTEXTUAL' | 'CAUTION';
  explanation: string;
}

export interface SymptomAssessmentResult {
  sessionId: string;
  createdAt: string;
  urgencyLevel: UrgencyLevel;
  emergencyAlertTriggered: boolean;
  emergencyGuidance?: string;
  summary: string;
  explainableFactors: SymptomReasoningFactor[];
  recommendedSpecialties: string[];
  recommendedNextSteps: string[];
  questionsForDoctor: string[];
  uncertaintyNotes?: string;
  disclaimer: string;
}

export interface SymptomSessionSummary {
  sessionId: string;
  primarySymptoms: string;
  severity: SymptomSeverity;
  urgencyLevel: UrgencyLevel;
  createdAt: string;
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

export interface AssistantMessage {
  id: string;
  runId?: string | null;
  role: 'USER' | 'ASSISTANT' | string;
  content: string;
  contentFormat?: string | null;
  structuredOutput?: Record<string, unknown> | null;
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
  structuredOutput: Record<string, unknown>;
  disclaimer: string;
  retentionDays: number;
  createdAt: string;
}
