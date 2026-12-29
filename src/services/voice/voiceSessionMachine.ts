import {
  DEFAULT_VOICE_LANGUAGE,
  assessTranscriptConfidence,
  createVoiceError,
  isVoiceLanguageCode,
  type VoiceError,
  type VoiceLanguageCode,
} from './voiceTypes';

export type VoiceSessionStatus =
  | 'IDLE'
  | 'REQUESTING_MICROPHONE'
  | 'LISTENING'
  | 'PROCESSING_SPEECH'
  | 'TRANSCRIPT_REVIEW'
  | 'SUBMITTING'
  | 'AGENT_EXECUTION'
  | 'SPEAKING'
  | 'INTERRUPTED'
  | 'ERROR';

export interface VoiceSessionState {
  status: VoiceSessionStatus;
  sessionActive: boolean;
  /** Preferred language for the next turn and for spoken playback. */
  language: VoiceLanguageCode;
  /** Language captured with the current/next transcription turn. */
  turnLanguage: VoiceLanguageCode | null;
  transcript: string;
  interimTranscript: string;
  confidence: number | null;
  confidenceAvailable: boolean;
  lowConfidence: boolean;
  transcriptEdited: boolean;
  error: VoiceError | null;
  notice: string | null;
  handsFree: boolean;
  handsFreeSilenceMs: number;
  /** When true (Advanced Voice Mode), natural turns auto-submit without manual review stops. */
  requireReviewOnLowConfidence: boolean;
  /** When true, microphone hardware capture and speech recognition are fully stopped. */
  muted: boolean;
  speakResponses: boolean;
  speechPaused: boolean;
  lastAssistantText: string | null;
  lastAssistantLanguage: VoiceLanguageCode | null;
  lastRunId: string | null;
  turnCount: number;
}

export interface VoicePreferences {
  language?: VoiceLanguageCode;
  handsFree?: boolean;
  handsFreeSilenceMs?: number;
  requireReviewOnLowConfidence?: boolean;
  speakResponses?: boolean;
}

export const DEFAULT_HANDS_FREE_SILENCE_MS = 1500;
export const MIN_HANDS_FREE_SILENCE_MS = 600;
export const MAX_HANDS_FREE_SILENCE_MS = 10000;

type TurnFields = Pick<
  VoiceSessionState,
  | 'transcript'
  | 'interimTranscript'
  | 'confidence'
  | 'confidenceAvailable'
  | 'lowConfidence'
  | 'transcriptEdited'
  | 'turnLanguage'
>;

export const EMPTY_TURN_FIELDS: TurnFields = {
  transcript: '',
  interimTranscript: '',
  confidence: null,
  confidenceAvailable: false,
  lowConfidence: false,
  transcriptEdited: false,
  turnLanguage: null,
};

function clampSilenceMs(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_HANDS_FREE_SILENCE_MS;
  return Math.min(
    MAX_HANDS_FREE_SILENCE_MS,
    Math.max(MIN_HANDS_FREE_SILENCE_MS, Math.round(value)),
  );
}

export function createInitialVoiceSessionState(
  preferences: VoicePreferences = {},
): VoiceSessionState {
  return {
    status: 'IDLE',
    sessionActive: false,
    language: isVoiceLanguageCode(preferences.language)
      ? preferences.language
      : DEFAULT_VOICE_LANGUAGE,
    turnLanguage: null,
    transcript: '',
    interimTranscript: '',
    confidence: null,
    confidenceAvailable: false,
    lowConfidence: false,
    transcriptEdited: false,
    error: null,
    notice: null,
    handsFree: preferences.handsFree ?? false,
    handsFreeSilenceMs: clampSilenceMs(
      preferences.handsFreeSilenceMs ?? DEFAULT_HANDS_FREE_SILENCE_MS,
    ),
    requireReviewOnLowConfidence: preferences.requireReviewOnLowConfidence ?? true,
    muted: false,
    speakResponses: preferences.speakResponses ?? true,
    speechPaused: false,
    lastAssistantText: null,
    lastAssistantLanguage: null,
    lastRunId: null,
    turnCount: 0,
  };
}

export type VoiceSessionAction =
  | { type: 'START_SESSION_REQUESTED' }
  | { type: 'MICROPHONE_GRANTED' }
  | { type: 'MICROPHONE_DENIED'; error: VoiceError }
  | { type: 'RECOGNITION_STARTED' }
  | { type: 'INTERIM_RESULT'; text: string }
  | {
      type: 'FINAL_RESULT';
      text: string;
      confidence?: number | null;
      language?: VoiceLanguageCode;
      requiresReview?: boolean;
    }
  | { type: 'HANDS_FREE_SILENCE_CONFIRMED' }
  | { type: 'RECOGNITION_ERROR'; error: VoiceError }
  | { type: 'EDIT_TRANSCRIPT'; text: string }
  | { type: 'CONFIRM_TRANSCRIPT' }
  | { type: 'CANCEL_REVIEW' }
  | { type: 'RETRY_LISTENING' }
  | { type: 'STOP_LISTENING' }
  | { type: 'AGENT_EXECUTION_STARTED' }
  | {
      type: 'ASSISTANT_RESPONSE_RECEIVED';
      speechText: string | null;
      willSpeak: boolean;
      runId?: string | null;
    }
  | { type: 'SPEECH_STARTED' }
  | { type: 'SPEECH_PAUSED' }
  | { type: 'SPEECH_RESUMED' }
  | { type: 'SPEECH_ENDED' }
  | { type: 'SPEECH_ERROR'; message: string }
  | { type: 'SPEECH_REPLAY_REQUESTED' }
  | { type: 'INTERRUPT' }
  | { type: 'RESUME_AFTER_INTERRUPT' }
  | { type: 'SUSPEND_VOICE'; message?: string }
  | { type: 'SUBMIT_FAILED'; error: VoiceError }
  | { type: 'TURN_CANCELLED'; message?: string }
  | { type: 'SET_LANGUAGE'; language: VoiceLanguageCode }
  | { type: 'SET_HANDS_FREE'; enabled: boolean }
  | { type: 'SET_HANDS_FREE_SILENCE_MS'; ms: number }
  | { type: 'SET_MUTED'; muted: boolean }
  | { type: 'SET_SPEAK_RESPONSES'; enabled: boolean }
  | { type: 'SET_NOTICE'; message: string | null }
  | { type: 'CLEAR_NOTICE' }
  | { type: 'END_SESSION' };

function isListeningStatus(status: VoiceSessionStatus): boolean {
  return status === 'LISTENING' || status === 'PROCESSING_SPEECH';
}

export function voiceSessionReducer(
  state: VoiceSessionState,
  action: VoiceSessionAction,
): VoiceSessionState {
  switch (action.type) {
    case 'START_SESSION_REQUESTED': {
      if (state.sessionActive) return state;
      return {
        ...state,
        status: 'REQUESTING_MICROPHONE',
        sessionActive: true,
        ...EMPTY_TURN_FIELDS,
        error: null,
        notice: null,
        muted: false,
        speechPaused: false,
        lastAssistantText: null,
        lastAssistantLanguage: null,
        lastRunId: null,
        turnCount: 0,
      };
    }

    case 'MICROPHONE_GRANTED': {
      if (!state.sessionActive) return state;
      if (
        state.status !== 'REQUESTING_MICROPHONE' &&
        state.status !== 'ERROR' &&
        state.status !== 'INTERRUPTED' &&
        state.status !== 'LISTENING'
      ) {
        return state;
      }
      return {
        ...state,
        status: 'LISTENING',
        ...EMPTY_TURN_FIELDS,
        error: null,
        notice: null,
        speechPaused: false,
      };
    }

    case 'MICROPHONE_DENIED': {
      return {
        ...state,
        status: 'ERROR',
        sessionActive: true,
        error: action.error,
        interimTranscript: '',
        confidence: null,
        confidenceAvailable: false,
        lowConfidence: false,
        speechPaused: false,
      };
    }

    case 'RECOGNITION_STARTED': {
      if (!state.sessionActive) return state;
      if (state.status !== 'LISTENING' && state.status !== 'REQUESTING_MICROPHONE') {
        return state;
      }
      return {
        ...state,
        status: 'LISTENING',
        error: null,
        speechPaused: false,
      };
    }

    case 'RECOGNITION_ERROR': {
      if (!state.sessionActive) return state;
      if (
        state.status !== 'REQUESTING_MICROPHONE' &&
        state.status !== 'LISTENING' &&
        state.status !== 'PROCESSING_SPEECH'
      ) {
        return state;
      }
      // Hands-free mode already captured a final transcript and may just be waiting for silence.
      // Keep that transcript and move it to explicit review instead of discarding it.
      if (state.status === 'PROCESSING_SPEECH' && state.transcript.trim().length > 0) {
        return {
          ...state,
          status: 'TRANSCRIPT_REVIEW',
          interimTranscript: '',
          notice: `${action.error.message} Review or edit the transcript before sending.`,
          speechPaused: false,
        };
      }
      return {
        ...state,
        status: 'ERROR',
        ...EMPTY_TURN_FIELDS,
        error: action.error,
        notice: null,
        speechPaused: false,
      };
    }

    case 'INTERIM_RESULT': {
      if (!state.sessionActive || !isListeningStatus(state.status)) return state;
      return {
        ...state,
        status: 'LISTENING',
        interimTranscript: action.text.trim(),
        error: null,
      };
    }

    case 'FINAL_RESULT': {
      if (!state.sessionActive || !isListeningStatus(state.status)) return state;
      const incoming = action.text.trim();
      if (!incoming) return state;
      const combined = `${state.transcript.trim()} ${incoming}`.replace(/\s+/g, ' ').trim();
      if (!combined) return state;

      const assessment = assessTranscriptConfidence(action.confidence);
      const confidence = assessment.confidenceAvailable
        ? (action.confidence as number)
        : state.confidence;
      const confidenceAvailable = assessment.confidenceAvailable || state.confidenceAvailable;
      const lowConfidence = assessment.confidenceAvailable
        ? assessment.lowConfidence
        : state.lowConfidence;

      const needsReview =
        !state.handsFree ||
        Boolean(action.requiresReview) ||
        (state.requireReviewOnLowConfidence && lowConfidence);

      return {
        ...state,
        status: needsReview ? 'TRANSCRIPT_REVIEW' : 'PROCESSING_SPEECH',
        transcript: combined,
        interimTranscript: '',
        confidence,
        confidenceAvailable,
        lowConfidence,
        transcriptEdited: false,
        turnLanguage: action.language ?? state.language,
        error: null,
        notice: null,
        speechPaused: false,
      };
    }

    case 'HANDS_FREE_SILENCE_CONFIRMED': {
      if (
        !state.sessionActive ||
        state.status !== 'PROCESSING_SPEECH' ||
        !state.handsFree ||
        (state.requireReviewOnLowConfidence && state.lowConfidence) ||
        state.transcript.trim().length === 0
      ) {
        return state;
      }
      return {
        ...state,
        status: 'SUBMITTING',
        error: null,
        notice: null,
      };
    }

    case 'EDIT_TRANSCRIPT': {
      if (!state.sessionActive || state.status !== 'TRANSCRIPT_REVIEW') return state;
      return {
        ...state,
        transcript: action.text,
        transcriptEdited: true,
      };
    }

    case 'CONFIRM_TRANSCRIPT': {
      if (!state.sessionActive) return state;
      const canSubmit =
        state.status === 'TRANSCRIPT_REVIEW' ||
        (state.status === 'ERROR' && state.error?.code === 'submit-failed');
      if (!canSubmit || state.transcript.trim().length === 0) return state;
      return {
        ...state,
        status: 'SUBMITTING',
        error: null,
        notice: null,
      };
    }

    case 'CANCEL_REVIEW': {
      if (!state.sessionActive) return state;
      if (state.status !== 'TRANSCRIPT_REVIEW' && state.status !== 'PROCESSING_SPEECH') {
        return state;
      }
      return {
        ...state,
        status: 'LISTENING',
        ...EMPTY_TURN_FIELDS,
        error: null,
        notice: null,
        speechPaused: false,
      };
    }

    case 'RETRY_LISTENING': {
      if (!state.sessionActive) return state;
      return {
        ...state,
        status: 'LISTENING',
        ...EMPTY_TURN_FIELDS,
        error: null,
        notice: null,
        speechPaused: false,
      };
    }

    case 'STOP_LISTENING': {
      if (!state.sessionActive || !isListeningStatus(state.status)) return state;
      const combined = `${state.transcript.trim()} ${state.interimTranscript.trim()}`
        .replace(/\s+/g, ' ')
        .trim();
      if (!combined) {
        return {
          ...state,
          status: 'ERROR',
          ...EMPTY_TURN_FIELDS,
          error: createVoiceError('no-speech'),
          notice: null,
          speechPaused: false,
        };
      }
      return {
        ...state,
        status: 'TRANSCRIPT_REVIEW',
        ...EMPTY_TURN_FIELDS,
        transcript: combined,
        transcriptEdited: false,
        turnLanguage: state.turnLanguage ?? state.language,
        error: null,
        notice: null,
        speechPaused: false,
      };
    }

    case 'AGENT_EXECUTION_STARTED': {
      if (state.status !== 'SUBMITTING') return state;
      return {
        ...state,
        status: 'AGENT_EXECUTION',
        error: null,
        notice: null,
      };
    }

    case 'ASSISTANT_RESPONSE_RECEIVED': {
      if (state.status !== 'SUBMITTING' && state.status !== 'AGENT_EXECUTION') return state;
      const speechText = action.speechText?.trim() || null;
      const lastAssistantText = speechText ?? state.lastAssistantText;
      const lastAssistantLanguage = speechText ? state.language : state.lastAssistantLanguage;
      const base: VoiceSessionState = {
        ...state,
        ...EMPTY_TURN_FIELDS,
        turnCount: state.turnCount + 1,
        lastRunId: action.runId ?? state.lastRunId,
        lastAssistantText,
        lastAssistantLanguage,
        error: null,
        notice: null,
        speechPaused: false,
      };
      if (!state.sessionActive) {
        return { ...base, status: 'IDLE' };
      }
      return {
        ...base,
        status: action.willSpeak && lastAssistantText ? 'SPEAKING' : 'LISTENING',
      };
    }

    case 'SPEECH_STARTED': {
      if (state.status !== 'SPEAKING') return state;
      return { ...state, speechPaused: false };
    }

    case 'SPEECH_PAUSED': {
      if (state.status !== 'SPEAKING') return state;
      return { ...state, speechPaused: true };
    }

    case 'SPEECH_RESUMED': {
      if (state.status !== 'SPEAKING') return state;
      return { ...state, speechPaused: false };
    }

    case 'SPEECH_ENDED': {
      if (state.status !== 'SPEAKING') return state;
      return {
        ...state,
        status: state.sessionActive ? 'LISTENING' : 'IDLE',
        ...EMPTY_TURN_FIELDS,
        speechPaused: false,
      };
    }

    case 'SPEECH_ERROR': {
      if (state.status !== 'SPEAKING') {
        return { ...state, notice: action.message };
      }
      return {
        ...state,
        status: state.sessionActive ? 'LISTENING' : 'IDLE',
        ...EMPTY_TURN_FIELDS,
        speechPaused: false,
        notice: action.message,
      };
    }

    case 'SPEECH_REPLAY_REQUESTED': {
      if (!state.sessionActive || !state.lastAssistantText) return state;
      if (
        state.status !== 'LISTENING' &&
        state.status !== 'PROCESSING_SPEECH' &&
        state.status !== 'INTERRUPTED'
      ) {
        return state;
      }
      return {
        ...state,
        status: 'SPEAKING',
        ...EMPTY_TURN_FIELDS,
        error: null,
        notice: null,
        speechPaused: false,
      };
    }

    case 'INTERRUPT': {
      if (state.status !== 'SPEAKING') return state;
      return {
        ...state,
        status: 'INTERRUPTED',
        ...EMPTY_TURN_FIELDS,
        speechPaused: false,
        notice: null,
      };
    }

    case 'RESUME_AFTER_INTERRUPT': {
      if (!state.sessionActive || state.status !== 'INTERRUPTED') return state;
      return {
        ...state,
        status: 'LISTENING',
        ...EMPTY_TURN_FIELDS,
        error: null,
        notice: null,
        speechPaused: false,
      };
    }

    case 'SUSPEND_VOICE': {
      if (!state.sessionActive) return state;
      const message =
        action.message ?? 'Voice paused because this tab was hidden. Return and tap Continue listening.';
      if (state.status === 'SPEAKING') {
        return {
          ...state,
          status: 'INTERRUPTED',
          ...EMPTY_TURN_FIELDS,
          speechPaused: false,
          notice: message,
        };
      }
      if (state.status === 'PROCESSING_SPEECH' && state.transcript.trim().length > 0) {
        return {
          ...state,
          status: 'TRANSCRIPT_REVIEW',
          interimTranscript: '',
          speechPaused: false,
          notice: `${message} Your transcript is ready to review.`,
        };
      }
      if (
        state.status === 'LISTENING' ||
        state.status === 'PROCESSING_SPEECH' ||
        state.status === 'REQUESTING_MICROPHONE' ||
        state.status === 'INTERRUPTED'
      ) {
        return {
          ...state,
          status: 'INTERRUPTED',
          ...EMPTY_TURN_FIELDS,
          speechPaused: false,
          notice: message,
        };
      }
      return state;
    }

    case 'SUBMIT_FAILED': {
      if (state.status !== 'SUBMITTING' && state.status !== 'AGENT_EXECUTION') return state;
      return {
        ...state,
        status: 'ERROR',
        error: action.error,
        interimTranscript: '',
        speechPaused: false,
      };
    }

    case 'TURN_CANCELLED': {
      if (state.status !== 'SUBMITTING' && state.status !== 'AGENT_EXECUTION') return state;
      return {
        ...state,
        status: state.sessionActive ? 'LISTENING' : 'IDLE',
        ...EMPTY_TURN_FIELDS,
        error: null,
        notice: action.message ?? 'Assistant response was cancelled. Listening again...',
        speechPaused: false,
      };
    }

    case 'SET_LANGUAGE': {
      if (!isVoiceLanguageCode(action.language)) return state;
      if (state.language === action.language) return state;
      if (isListeningStatus(state.status)) {
        return {
          ...state,
          language: action.language,
          status: 'LISTENING',
          ...EMPTY_TURN_FIELDS,
          error: null,
          notice: null,
          speechPaused: false,
        };
      }
      return {
        ...state,
        language: action.language,
      };
    }

    case 'SET_HANDS_FREE': {
      if (state.handsFree === action.enabled) return state;
      if (!action.enabled && state.status === 'PROCESSING_SPEECH') {
        return {
          ...state,
          handsFree: false,
          status: 'TRANSCRIPT_REVIEW',
          interimTranscript: '',
        };
      }
      return {
        ...state,
        handsFree: action.enabled,
      };
    }

    case 'SET_HANDS_FREE_SILENCE_MS': {
      const handsFreeSilenceMs = clampSilenceMs(action.ms);
      if (handsFreeSilenceMs === state.handsFreeSilenceMs) return state;
      return {
        ...state,
        handsFreeSilenceMs,
      };
    }

    case 'SET_MUTED': {
      if (state.muted === action.muted) return state;
      if (action.muted && isListeningStatus(state.status)) {
        return {
          ...state,
          status: 'LISTENING',
          ...EMPTY_TURN_FIELDS,
          muted: true,
        };
      }
      return {
        ...state,
        muted: action.muted,
      };
    }

    case 'SET_SPEAK_RESPONSES': {
      if (state.speakResponses === action.enabled) return state;
      if (!action.enabled && state.status === 'SPEAKING') {
        return {
          ...state,
          speakResponses: false,
          status: state.sessionActive ? 'LISTENING' : 'IDLE',
          ...EMPTY_TURN_FIELDS,
          speechPaused: false,
        };
      }
      return {
        ...state,
        speakResponses: action.enabled,
      };
    }

    case 'SET_NOTICE': {
      return {
        ...state,
        notice: action.message,
      };
    }

    case 'CLEAR_NOTICE': {
      if (!state.notice) return state;
      return { ...state, notice: null };
    }

    case 'END_SESSION': {
      return {
        ...state,
        status: 'IDLE',
        sessionActive: false,
        ...EMPTY_TURN_FIELDS,
        error: null,
        notice: null,
        muted: false,
        speechPaused: false,
        lastAssistantText: null,
        lastAssistantLanguage: null,
        lastRunId: null,
        turnCount: 0,
      };
    }

    default:
      return state;
  }
}

export const VOICE_STATUS_MESSAGES: Record<VoiceSessionStatus, string> = {
  IDLE: 'Voice mode is off',
  REQUESTING_MICROPHONE: 'Waiting for microphone permission...',
  LISTENING: 'Listening to you...',
  PROCESSING_SPEECH: 'Finishing your utterance...',
  TRANSCRIPT_REVIEW: 'Reviewing transcription...',
  SUBMITTING: 'MediBridge is thinking...',
  AGENT_EXECUTION: 'Agents are working...',
  SPEAKING: 'Speaking response...',
  INTERRUPTED: 'Voice paused — tap Continue listening',
  ERROR: 'Voice mode needs attention',
};

export function getVoiceStatusMessage(status: VoiceSessionStatus): string {
  return VOICE_STATUS_MESSAGES[status] ?? '';
}

export function isMicrophoneActiveStatus(status: VoiceSessionStatus): boolean {
  return status === 'LISTENING' || status === 'PROCESSING_SPEECH';
}
