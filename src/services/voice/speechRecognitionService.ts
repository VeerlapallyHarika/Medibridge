import {
  createVoiceError,
  type SpeechRecognitionHandlers,
  type SpeechRecognitionProvider,
  type SpeechRecognitionStartOptions,
  type VoiceError,
} from './voiceTypes';

/**
 * Minimal structural types for the browser Web Speech API. SpeechRecognition is still not present
 * in every TypeScript DOM lib, and support differs between browsers, so we keep the shape local.
 */
interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onaudiostart: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

interface SpeechRecognitionWindow extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

/**
 * Returns the browser-native SpeechRecognition constructor if this browser provides one.
 * Firefox (as of writing) does not implement Web Speech recognition.
 */
export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const speechWindow = window as SpeechRecognitionWindow;
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition ?? null;
}

export function mapSpeechRecognitionErrorCode(code: string | undefined): VoiceError {
  switch (code) {
    case 'not-allowed':
    case 'permission-denied':
      return createVoiceError('permission-denied');
    case 'service-not-allowed':
      return createVoiceError('service-unavailable');
    case 'no-speech':
      return createVoiceError('no-speech');
    case 'audio-capture':
      return createVoiceError('audio-capture');
    case 'network':
      return createVoiceError('network');
    case 'language-not-supported':
      return createVoiceError('language-not-supported');
    case 'aborted':
      // Intentional aborts are filtered out by the provider; a non-intentional abort is an
      // unexpected stop of the recognition service.
      return createVoiceError('recognition-interrupted');
    default:
      return createVoiceError('unknown');
  }
}

/**
 * Explicit, user-initiated microphone permission request. The temporary media stream is stopped
 * immediately; no audio is recorded, uploaded or persisted by MediBridge.
 */
export async function requestMicrophonePermission(): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw createVoiceError(
      'microphone-unavailable',
      'This browser cannot request microphone access here. Continue with text chat.',
    );
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Track may already be stopped by the browser.
      }
    });
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
      throw createVoiceError('permission-denied');
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      throw createVoiceError('microphone-unavailable');
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      throw createVoiceError('audio-capture');
    }
    throw createVoiceError('microphone-unavailable');
  }
}

export interface BrowserSpeechRecognitionProviderOptions {
  /** Primarily for tests or for injecting a future non-browser provider. */
  constructorOverride?: SpeechRecognitionConstructor | null;
  /** Delay before a browser-driven restart after an unexpected end event. */
  restartDelayMs?: number;
  /** Longer delays are intentionally not used; this only spaces automatic restarts. */
  onRestart?: () => void;
}

interface StartConfiguration {
  handlers: SpeechRecognitionHandlers;
  autoRestart: boolean;
  locale: string;
}

/**
 * Browser Web Speech API implementation of {@link SpeechRecognitionProvider}.
 *
 * - Uses the provider's native interim/final results and speech-end events.
 * - Only emits final text through `onFinal`; partial text is reported separately through `onInterim`.
 * - Never submits, translates, corrects or stores transcripts.
 */
export class BrowserSpeechRecognitionProvider implements SpeechRecognitionProvider {
  readonly kind = 'browser-web-speech';

  private readonly constructorOverride?: SpeechRecognitionConstructor | null;
  private readonly restartDelayMs: number;
  private readonly onRestart?: () => void;

  private recognition: SpeechRecognitionLike | null = null;
  private config: StartConfiguration | null = null;
  private active = false;
  private shouldRun = false;
  private intentionalAbort = false;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: BrowserSpeechRecognitionProviderOptions = {}) {
    this.constructorOverride = options.constructorOverride;
    this.restartDelayMs = options.restartDelayMs ?? 300;
    this.onRestart = options.onRestart;
  }

  isSupported(): boolean {
    if (this.constructorOverride !== undefined) {
      return this.constructorOverride !== null;
    }
    return getSpeechRecognitionConstructor() !== null;
  }

  isActive(): boolean {
    return this.active;
  }

  setLanguage(locale: string): void {
    if (this.config) {
      this.config.locale = locale;
    }
    if (this.recognition) {
      try {
        this.recognition.lang = locale;
      } catch {
        // Some engines disallow changing language on an active instance; next start applies it.
      }
    }
  }

  async start(options: SpeechRecognitionStartOptions): Promise<void> {
    const Ctor = this.resolveConstructor();
    if (!Ctor) {
      throw createVoiceError('unsupported-recognition');
    }

    this.clearRestartTimer();
    this.teardownRecognition(true);

    this.config = {
      handlers: options.handlers,
      autoRestart: options.autoRestart ?? options.continuous ?? false,
      locale: options.locale,
    };
    this.shouldRun = true;
    this.intentionalAbort = false;

    this.spawnRecognition(Ctor, options.continuous ?? true);
  }

  stop(): void {
    this.shouldRun = false;
    this.clearRestartTimer();
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Already stopped.
      }
    }
  }

  abort(): void {
    this.shouldRun = false;
    this.intentionalAbort = true;
    this.clearRestartTimer();
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // Already aborted.
      }
    }
  }

  private resolveConstructor(): SpeechRecognitionConstructor | null {
    if (this.constructorOverride !== undefined) {
      return this.constructorOverride;
    }
    return getSpeechRecognitionConstructor();
  }

  private spawnRecognition(Ctor: SpeechRecognitionConstructor, continuous: boolean): void {
    const config = this.config;
    if (!config) return;

    const recognition = new Ctor();
    recognition.continuous = continuous;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.lang = config.locale;

    recognition.onstart = () => {
      if (this.recognition !== recognition) return;
      this.active = true;
      config.handlers.onStart?.();
    };

    recognition.onaudiostart = () => {
      // Kept for completeness; no audio is captured by MediBridge.
    };

    recognition.onspeechstart = () => {
      if (this.recognition !== recognition) return;
      config.handlers.onSpeechStart?.();
    };

    recognition.onspeechend = () => {
      if (this.recognition !== recognition) return;
      config.handlers.onSpeechEnd?.();
    };

    recognition.onresult = (event) => {
      if (this.recognition !== recognition) return;
      this.handleResult(event, config.handlers);
    };

    recognition.onerror = (event) => {
      if (this.recognition !== recognition) return;
      const error = mapSpeechRecognitionErrorCode(event.error);
      const wasIntentionalAbort = this.intentionalAbort && event.error === 'aborted';
      if (wasIntentionalAbort) {
        return;
      }
      if (error.code !== 'no-speech') {
        this.active = false;
      }
      if (error.code !== 'no-speech' || !config.autoRestart) {
        this.shouldRun = false;
      }
      config.handlers.onError?.(error);
    };

    recognition.onend = () => {
      if (this.recognition !== recognition) return;
      this.active = false;
      config.handlers.onEnd?.();
      const canRestart =
        this.shouldRun &&
        config.autoRestart &&
        !this.intentionalAbort &&
        (typeof document === 'undefined' || !document.hidden) &&
        this.recognition === recognition;
      if (canRestart) {
        this.restartTimer = setTimeout(() => {
          this.restartTimer = null;
          if (!this.shouldRun || !this.config) return;
          const CurrentCtor = this.resolveConstructor();
          if (!CurrentCtor) return;
          this.onRestart?.();
          try {
            this.teardownRecognition(false);
            this.spawnRecognition(CurrentCtor, true);
          } catch {
            const error = createVoiceError('recognition-interrupted');
            this.shouldRun = false;
            this.config?.handlers.onError?.(error);
          }
        }, this.restartDelayMs);
      }
    };

    this.recognition = recognition;

    try {
      recognition.start();
      this.active = true;
    } catch (error) {
      this.recognition = null;
      this.active = false;
      this.shouldRun = false;
      const name = (error as { name?: string } | null)?.name;
      if (name === 'InvalidStateError') {
        throw createVoiceError(
          'recognition-interrupted',
          'Speech recognition is already starting. Please wait a moment and try again.',
        );
      }
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        throw createVoiceError('permission-denied');
      }
      throw createVoiceError('unknown');
    }
  }

  private handleResult(event: SpeechRecognitionEventLike, handlers: SpeechRecognitionHandlers): void {
    const finalParts: string[] = [];
    const interimParts: string[] = [];
    const alternatives: string[] = [];
    let confidenceSum = 0;
    let confidenceCount = 0;

    const results = event.results;
    for (let i = event.resultIndex; i < results.length; i++) {
      const result = results[i];
      if (!result || result.length === 0) continue;
      const top = result[0];
      const text = (top?.transcript ?? '').trim();
      if (!text) continue;
      if (result.isFinal) {
        finalParts.push(text);
        if (typeof top.confidence === 'number' && top.confidence > 0) {
          confidenceSum += top.confidence;
          confidenceCount += 1;
        }
        for (let alt = 1; alt < Math.min(result.length, 3); alt++) {
          const altText = result[alt]?.transcript?.trim();
          if (altText) alternatives.push(altText);
        }
      } else {
        interimParts.push(text);
      }
    }

    if (finalParts.length > 0) {
      const confidence =
        confidenceCount > 0
          ? Math.round((confidenceSum / confidenceCount) * 1000) / 1000
          : undefined;
      handlers.onFinal?.(
        finalParts.join(' '),
        confidence,
        alternatives.length > 0 ? alternatives : undefined,
      );
      return;
    }
    if (interimParts.length > 0) {
      handlers.onInterim?.(interimParts.join(' '));
    }
  }

  private teardownRecognition(abort: boolean): void {
    if (!this.recognition) return;
    const current = this.recognition;
    this.recognition = null;
    current.onstart = null;
    current.onresult = null;
    current.onerror = null;
    current.onend = null;
    current.onspeechstart = null;
    current.onspeechend = null;
    current.onaudiostart = null;
    try {
      if (abort) current.abort();
      else current.stop();
    } catch {
      // Instance may already be inactive.
    }
  }

  private clearRestartTimer(): void {
    if (this.restartTimer !== null) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }
}

export function createBrowserSpeechRecognitionProvider(): SpeechRecognitionProvider {
  return new BrowserSpeechRecognitionProvider();
}
