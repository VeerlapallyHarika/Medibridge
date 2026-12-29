import {
  createVoiceError,
  type SpeechSynthesisHandlers,
  type SpeechSynthesisProvider,
  type SpeechSynthesisSpeakOptions,
  type SpeechSynthesisVoiceInfo,
} from './voiceTypes';

interface SpeechSynthesisUtteranceConstructor {
  new (text?: string): SpeechSynthesisUtterance;
}

interface SynthesisWindow {
  speechSynthesis?: SpeechSynthesis;
  SpeechSynthesisUtterance?: SpeechSynthesisUtteranceConstructor;
}

export type VoiceMatchQuality = 'exact' | 'language' | 'none';

export interface VoiceSelection<T extends SpeechSynthesisVoiceInfo> {
  voice: T | null;
  match: VoiceMatchQuality;
}

function normalizeLocale(locale: string): string {
  return locale.trim().toLowerCase().replace(/_/g, '-');
}

/**
 * Chooses the best available browser voice for a locale. It never throws or blocks speech: if no
 * exact voice exists, the browser may still speak using the utterance's `lang` with a fallback voice.
 */
export function selectBestVoice<T extends SpeechSynthesisVoiceInfo>(
  voices: readonly T[],
  locale: string,
): VoiceSelection<T> {
  const target = normalizeLocale(locale);
  const language = target.split('-')[0];
  const normalized = voices.map((voice) => ({
    voice,
    lang: normalizeLocale(voice.lang || ''),
  }));

  const exact = normalized.find((entry) => entry.lang === target);
  if (exact) return { voice: exact.voice, match: 'exact' };

  const sameLanguage = normalized.filter(
    (entry) => entry.lang === language || entry.lang.startsWith(`${language}-`),
  );
  if (sameLanguage.length > 0) {
    const local = sameLanguage.find((entry) => entry.voice.localService);
    return { voice: (local ?? sameLanguage[0]).voice, match: 'language' };
  }

  return { voice: null, match: 'none' };
}

function looksLikeStructuredJson(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.startsWith('{') || trimmed.startsWith('[');
}

function extractStructuredText(raw: string): string | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (Array.isArray(parsed)) {
      const values = parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
      return values.length > 0 ? values.join('. ') : null;
    }
    const obj = parsed as Record<string, unknown>;
    const parts: string[] = [];
    const pushString = (value: unknown) => {
      if (typeof value === 'string' && value.trim()) parts.push(value.trim());
    };
    const pushList = (value: unknown) => {
      if (!Array.isArray(value)) return;
      value.forEach((item) => pushString(item));
    };
    pushString(obj.summary);
    pushList(obj.keyPoints);
    pushList(obj.nextSteps);
    pushString(obj.emergencyGuidance);
    pushString(obj.disclaimer);
    if (parts.length === 0) {
      Object.values(obj).forEach((value) => {
        if (typeof value === 'string') pushString(value);
      });
    }
    return parts.length > 0
      ? parts.map((part) => (/[.!?।]$/.test(part) ? part : `${part}.`)).join(' ')
      : null;
  } catch {
    return null;
  }
}

/**
 * Converts assistant markdown/plain text into speech-only text. It never mutates the displayed
 * response and does not normalize numbers, dosages, units or medication names.
 */
export function sanitizeTextForSpeech(raw: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  if (looksLikeStructuredJson(trimmed)) {
    const extracted = extractStructuredText(trimmed);
    if (!extracted) {
      return 'The assistant returned a structured response. Please review it on screen.';
    }
    return sanitizeTextForSpeech(extracted);
  }

  let text = raw.replace(/\r\n/g, '\n');
  text = text.replace(/```[\s\S]*?```/g, ' ');
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  text = text.replace(/<[^>]+>/g, ' ');

  const cleanLines: string[] = [];
  for (const rawLine of text.split('\n')) {
    const trimmedLine = rawLine.trim();
    if (!trimmedLine) continue;
    if (/^\|?[\s:|-]+\|?$/.test(trimmedLine) && trimmedLine.includes('-')) {
      continue;
    }

    let line = trimmedLine;
    line = line.replace(/^#{1,6}\s+/, '');
    line = line.replace(/^>\s?/, '');
    line = line.replace(/^([-*+]|\d+[.)])\s+/, '');
    line = line.replace(/`([^`]*)`/g, '$1');
    line = line.replace(/(\*\*|__)(.*?)\1/g, '$2');
    line = line.replace(/~~(.*?)~~/g, '$1');
    line = line.replace(/\*(.*?)\*/g, '$1');
    line = line.replace(/_(.*?)_/g, '$1');
    line = line.replace(/^\|\s*/, '').replace(/\s*\|$/, '');
    line = line.replace(/\s*\|\s*/g, ', ');
    line = line.replace(/https?:\/\/\S+/g, ' ');
    line = line.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    if (!/[.!?:;।]$/.test(line)) {
      line = `${line}.`;
    }
    cleanLines.push(line);
  }

  return cleanLines.join(' ').trim();
}

export interface SpeakableResponseSource {
  summary?: string | null;
  content?: string | null;
  keyPoints?: readonly string[] | null;
  nextSteps?: readonly string[] | null;
  disclaimer?: string | null;
  emergencyGuidance?: string | null;
  emergencyAlertTriggered?: boolean | null;
  responseType?: string | null;
}

/**
 * Builds the patient-facing spoken version of an assistant response from the existing response
 * fields only. Technical workflow metadata, routing reasons, agent logs and raw JSON are excluded.
 */
export function buildSpeakableResponseText(source: SpeakableResponseSource): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  const addPart = (value: string | null | undefined) => {
    if (!value) return;
    const clean = sanitizeTextForSpeech(value);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    parts.push(clean);
  };

  const isEmergency =
    source.emergencyAlertTriggered === true || source.responseType === 'EMERGENCY_ESCALATION';
  const summarySource = (source.summary ?? '').trim() || (source.content ?? '').trim();

  if (isEmergency && source.emergencyGuidance) {
    addPart(source.emergencyGuidance);
  }
  if (summarySource) {
    addPart(summarySource);
  }
  (source.keyPoints ?? []).slice(0, 6).forEach((point) => addPart(point));
  (source.nextSteps ?? []).slice(0, 5).forEach((step) => addPart(step));
  if (source.disclaimer) {
    addPart(source.disclaimer);
  }
  return parts.join(' ').trim();
}

export interface BrowserSpeechSynthesisProviderOptions {
  synthesis?: SpeechSynthesis | null;
  utteranceConstructor?: SpeechSynthesisUtteranceConstructor | null;
}

/**
 * Browser SpeechSynthesis implementation of {@link SpeechSynthesisProvider}.
 *
 * Guarantees:
 * - A new utterance always cancels the previous one (no overlapping speech).
 * - Stale utterance events from cancelled speech are ignored via a generation token.
 * - Missing/uninstalled voices fall back to the browser's default voice for the utterance `lang`.
 */
export class BrowserSpeechSynthesisProvider implements SpeechSynthesisProvider {
  readonly kind = 'browser-speech-synthesis';

  private readonly synthesis: SpeechSynthesis | null;
  private readonly UtteranceCtor: SpeechSynthesisUtteranceConstructor | null;
  private generation = 0;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private readonly listeners = new Set<() => void>();
  private voicesChangedBound = false;
  private disposed = false;

  constructor(options: BrowserSpeechSynthesisProviderOptions = {}) {
    if (options.synthesis !== undefined) {
      this.synthesis = options.synthesis;
    } else if (typeof window !== 'undefined') {
      this.synthesis = (window as unknown as SynthesisWindow).speechSynthesis ?? null;
    } else {
      this.synthesis = null;
    }

    if (options.utteranceConstructor !== undefined) {
      this.UtteranceCtor = options.utteranceConstructor;
    } else if (typeof window !== 'undefined') {
      this.UtteranceCtor =
        (window as unknown as SynthesisWindow).SpeechSynthesisUtterance ?? null;
    } else {
      this.UtteranceCtor = null;
    }
  }

  isSupported(): boolean {
    return Boolean(this.synthesis && this.UtteranceCtor);
  }

  private handleVoicesChanged = () => {
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch {
        // A listener error must not affect speech synthesis.
      }
    });
  };

  private ensureVoicesListener(): void {
    if (this.voicesChangedBound || !this.synthesis || this.disposed) return;
    try {
      this.synthesis.addEventListener?.('voiceschanged', this.handleVoicesChanged);
      this.voicesChangedBound = true;
    } catch {
      // Some older engines only expose onvoiceschanged; polling by callers still works.
    }
  }

  onVoicesChanged(listener: () => void): () => void {
    this.ensureVoicesListener();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getVoices(): SpeechSynthesisVoiceInfo[] {
    if (!this.synthesis) return [];
    try {
      return this.synthesis.getVoices().map((voice) => ({
        name: voice.name,
        lang: voice.lang,
        default: Boolean(voice.default),
        localService: voice.localService,
      }));
    } catch {
      return [];
    }
  }

  private selectNativeVoice(locale: string): SpeechSynthesisVoice | null {
    if (!this.synthesis) return null;
    try {
      const voices = this.synthesis.getVoices();
      const selection = selectBestVoice(voices, locale);
      return selection.voice;
    } catch {
      return null;
    }
  }

  speak(text: string, options: SpeechSynthesisSpeakOptions): void {
    const cleanText = sanitizeTextForSpeech(text);
    if (!cleanText) {
      options.handlers.onError?.(
        createVoiceError('unknown', 'The assistant response has no readable text to speak.'),
      );
      return;
    }
    if (!this.synthesis || !this.UtteranceCtor) {
      options.handlers.onError?.(createVoiceError('unsupported-synthesis'));
      return;
    }

    // Cancel any previous utterance before starting the next one and invalidate stale callbacks.
    this.generation += 1;
    const generation = this.generation;
    const hadUtterance = this.currentUtterance !== null;
    this.currentUtterance = null;
    try {
      if (hadUtterance || this.synthesis.speaking || this.synthesis.pending) {
        this.synthesis.cancel();
      }
    } catch {
      // Ignore cancellation failures; the new utterance still replaces the queue.
    }

    const utterance = new this.UtteranceCtor(cleanText);
    utterance.lang = options.locale;
    const voice = this.selectNativeVoice(options.locale);
    if (voice) {
      utterance.voice = voice;
    }
    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.volume = 1;

    const handlers: SpeechSynthesisHandlers = options.handlers;

    utterance.onstart = () => {
      if (generation !== this.generation) return;
      handlers.onStart?.();
    };
    utterance.onboundary = () => {
      if (generation !== this.generation) return;
      handlers.onBoundary?.();
    };
    utterance.onend = () => {
      if (generation !== this.generation) return;
      this.currentUtterance = null;
      handlers.onEnd?.();
    };
    utterance.onerror = (event) => {
      if (generation !== this.generation) return;
      this.currentUtterance = null;
      const reason = event.error;
      if (reason === 'canceled' || reason === 'interrupted') {
        // A cancellation should already have advanced the generation; treat defensively.
        return;
      }
      if (reason === 'not-allowed') {
        handlers.onError?.(
          createVoiceError(
            'unsupported-synthesis',
            'The browser blocked speech playback. Tap Play to try again or keep using text.',
          ),
        );
        return;
      }
      handlers.onError?.(
        createVoiceError(
          'service-unavailable',
          'Spoken playback failed or no suitable voice is installed. The response remains available as text.',
        ),
      );
    };
    utterance.onpause = () => {
      if (generation !== this.generation) return;
      handlers.onPause?.();
    };
    utterance.onresume = () => {
      if (generation !== this.generation) return;
      handlers.onResume?.();
    };

    this.currentUtterance = utterance;
    try {
      if (this.synthesis.paused) {
        this.synthesis.resume();
      }
      this.synthesis.speak(utterance);
    } catch {
      this.currentUtterance = null;
      handlers.onError?.(createVoiceError('service-unavailable'));
    }
  }

  pause(): void {
    if (!this.synthesis) return;
    try {
      this.synthesis.pause();
    } catch {
      // Ignore unsupported pause.
    }
  }

  resume(): void {
    if (!this.synthesis) return;
    try {
      this.synthesis.resume();
    } catch {
      // Ignore unsupported resume.
    }
  }

  stop(): void {
    this.generation += 1;
    this.currentUtterance = null;
    if (!this.synthesis) return;
    try {
      this.synthesis.cancel();
    } catch {
      // Ignore cancel failure.
    }
  }

  isSpeaking(): boolean {
    if (!this.synthesis) return false;
    try {
      return this.synthesis.speaking || this.synthesis.pending || this.currentUtterance !== null;
    } catch {
      return false;
    }
  }

  isPaused(): boolean {
    if (!this.synthesis) return false;
    try {
      return this.synthesis.paused;
    } catch {
      return false;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.listeners.clear();
    if (this.voicesChangedBound && this.synthesis) {
      try {
        this.synthesis.removeEventListener?.('voiceschanged', this.handleVoicesChanged);
      } catch {
        // Ignore cleanup failure.
      }
      this.voicesChangedBound = false;
    }
  }
}

export function createBrowserSpeechSynthesisProvider(): SpeechSynthesisProvider {
  return new BrowserSpeechSynthesisProvider();
}
