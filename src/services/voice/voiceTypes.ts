/**
 * Shared types, language catalogue and provider contracts for the multilingual voice assistant.
 *
 * The contracts are intentionally provider-agnostic. The initial implementation uses the browser
 * Web Speech API (SpeechRecognition + SpeechSynthesis), but a dedicated production STT/TTS provider
 * can be plugged in later by implementing the same interfaces without touching the UI or assistant
 * submission pipeline.
 */

export interface VoiceLanguageOption {
  /** BCP-47 locale sent to recognition, synthesis and the existing assistant `locale` field. */
  code: string;
  label: string;
  nativeLabel: string;
  /** Short, honest note shown in the language selector where relevant. */
  limitation: string;
}

export const VOICE_LANGUAGES: readonly VoiceLanguageOption[] = [
  {
    code: 'en-IN',
    label: 'English (India)',
    nativeLabel: 'English',
    limitation: 'Browser speech recognition support varies by browser and version.',
  },
  {
    code: 'hi-IN',
    label: 'Hindi (India)',
    nativeLabel: 'हिन्दी',
    limitation: 'Recognition availability depends on the browser speech engine; English medical terms may be transliterated.',
  },
  {
    code: 'te-IN',
    label: 'Telugu (India)',
    nativeLabel: 'తెలుగు',
    limitation: 'Recognition and installed Telugu voices vary by browser and operating system.',
  },
];

export type VoiceLanguageCode = 'en-IN' | 'hi-IN' | 'te-IN';

export const DEFAULT_VOICE_LANGUAGE: VoiceLanguageCode = 'en-IN';

const VOICE_LANGUAGE_CODES = new Set<string>(VOICE_LANGUAGES.map((language) => language.code));

export function isVoiceLanguageCode(value: unknown): value is VoiceLanguageCode {
  return typeof value === 'string' && VOICE_LANGUAGE_CODES.has(value);
}

export function getVoiceLanguage(code: string): VoiceLanguageOption {
  return VOICE_LANGUAGES.find((language) => language.code === code) ?? VOICE_LANGUAGES[0];
}

export const LOW_CONFIDENCE_THRESHOLD = 0.72;

export interface TranscriptConfidenceAssessment {
  confidenceAvailable: boolean;
  lowConfidence: boolean;
}

/**
 * Browser speech engines do not always report confidence (some return 0 or omit it). A missing
 * confidence value is treated as "unavailable", never as a high-confidence signal. Low confidence
 * always forces manual review, even in hands-free mode.
 */
export function assessTranscriptConfidence(
  confidence: number | null | undefined,
  threshold: number = LOW_CONFIDENCE_THRESHOLD,
): TranscriptConfidenceAssessment {
  const available =
    typeof confidence === 'number' && Number.isFinite(confidence) && confidence > 0;
  if (!available) {
    return { confidenceAvailable: false, lowConfidence: false };
  }
  return {
    confidenceAvailable: true,
    lowConfidence: Math.min(1, confidence) < threshold,
  };
}

export function formatConfidencePercent(confidence: number | null | undefined): string | null {
  if (typeof confidence !== 'number' || !Number.isFinite(confidence) || confidence <= 0) {
    return null;
  }
  return `${Math.round(Math.min(1, confidence) * 100)}%`;
}

export type VoiceErrorCode =
  | 'permission-denied'
  | 'microphone-unavailable'
  | 'unsupported-recognition'
  | 'unsupported-synthesis'
  | 'no-speech'
  | 'network'
  | 'service-unavailable'
  | 'language-not-supported'
  | 'audio-capture'
  | 'aborted'
  | 'recognition-interrupted'
  | 'submit-failed'
  | 'cancelled'
  | 'busy'
  | 'unknown';

export interface VoiceError {
  code: VoiceErrorCode;
  message: string;
  /** True when the patient can retry from the voice panel. */
  recoverable: boolean;
  /** True when ordinary text chat remains the safe fallback. */
  fallbackToText: boolean;
}

const VOICE_ERROR_MESSAGES: Record<VoiceErrorCode, string> = {
  'permission-denied':
    'Microphone permission was denied. Allow microphone access in your browser settings, or continue with text chat.',
  'microphone-unavailable':
    'No microphone is available, or it is in use by another application. You can continue with text chat.',
  'unsupported-recognition':
    'Speech recognition is not supported in this browser. Use text chat, or try a current version of Chrome or Edge.',
  'unsupported-synthesis':
    'Spoken responses are not supported in this browser. Assistant responses will still appear as text.',
  'no-speech': 'No speech was detected. Tap Try again and speak clearly.',
  network:
    "The browser's speech recognition service is unavailable. Check your connection or continue with text chat.",
  'service-unavailable':
    "The browser's speech recognition service is unavailable right now. Please try again or continue with text chat.",
  'language-not-supported':
    "The selected language is not supported by this browser's speech engine. Try English (India), or edit your message in text chat.",
  'audio-capture':
    'The microphone could not be started. Check that it is connected and not being used by another app.',
  aborted: 'Speech recognition was stopped.',
  'recognition-interrupted':
    'Speech recognition stopped unexpectedly. Tap Try again to resume listening, or continue with text chat.',
  'submit-failed':
    'Could not send your message to MediBridge. Check your connection and try again, or switch to text chat.',
  cancelled: 'The assistant request was cancelled.',
  busy: 'Another message is still being processed. Please wait for it to finish.',
  unknown: 'Voice mode encountered an unexpected error. You can retry or continue with text chat.',
};

const NON_RECOVERABLE_ERROR_CODES = new Set<VoiceErrorCode>([
  'unsupported-recognition',
  'unsupported-synthesis',
]);

export function createVoiceError(code: VoiceErrorCode, message?: string): VoiceError {
  return {
    code,
    message: message?.trim() || VOICE_ERROR_MESSAGES[code],
    recoverable: !NON_RECOVERABLE_ERROR_CODES.has(code),
    fallbackToText: code !== 'aborted',
  };
}

export interface SpeechRecognitionHandlers {
  onStart?: () => void;
  onSpeechStart?: () => void;
  onSpeechEnd?: () => void;
  onInterim?: (text: string, confidence?: number) => void;
  onFinal?: (text: string, confidence?: number, alternatives?: string[]) => void;
  onEnd?: () => void;
  onError?: (error: VoiceError) => void;
}

export interface SpeechRecognitionStartOptions {
  locale: string;
  /** Keep recognition active across provider end-of-utterance events when supported. */
  continuous?: boolean;
  /** Restart after an unexpected provider end or a no-speech timeout (hands-free mode). */
  autoRestart?: boolean;
  handlers: SpeechRecognitionHandlers;
}

/**
 * Provider contract for speech-to-text. Returned transcripts must be passed through verbatim;
 * this layer must never translate or "correct" medication names, allergies, dosages or values.
 */
export interface SpeechRecognitionProvider {
  readonly kind: string;
  isSupported(): boolean;
  start(options: SpeechRecognitionStartOptions): Promise<void>;
  stop(): void;
  abort(): void;
  setLanguage(locale: string): void;
  isActive(): boolean;
}

export interface SpeechSynthesisVoiceInfo {
  name: string;
  lang: string;
  default: boolean;
  localService?: boolean;
}

export interface SpeechSynthesisHandlers {
  onStart?: () => void;
  onEnd?: () => void;
  onBoundary?: () => void;
  onError?: (error: VoiceError) => void;
  onPause?: () => void;
  onResume?: () => void;
}

export interface SpeechSynthesisSpeakOptions {
  locale: string;
  handlers: SpeechSynthesisHandlers;
}

/**
 * Provider contract for text-to-speech. Implementations must cancel any in-flight utterance before
 * starting a new one so two responses can never play over each other.
 */
export interface SpeechSynthesisProvider {
  readonly kind: string;
  isSupported(): boolean;
  speak(text: string, options: SpeechSynthesisSpeakOptions): void;
  pause(): void;
  resume(): void;
  stop(): void;
  isSpeaking(): boolean;
  isPaused(): boolean;
  getVoices(): SpeechSynthesisVoiceInfo[];
  onVoicesChanged(listener: () => void): () => void;
  dispose(): void;
}
