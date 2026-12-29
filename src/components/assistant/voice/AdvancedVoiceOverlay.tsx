import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Globe2,
  MessageSquareText,
  Mic,
  MicOff,
  PhoneOff,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { cn } from '@/lib/utils';
import type { AssistantMessage } from '@/types/ai';
import type { UseVoiceConversationResult } from '@/hooks/useVoiceConversation';
import {
  VOICE_LANGUAGES,
  getVoiceLanguage,
  type VoiceLanguageCode,
} from '@/services/voice/voiceTypes';

export interface AdvancedVoiceOverlayProps {
  open: boolean;
  voice: UseVoiceConversationResult;
  messages: AssistantMessage[];
  aiConsentGranted?: boolean;
  onConsentChange?: (granted: boolean) => void;
  /** Real running agent names from backend workflow SSE/polling (never fabricated). */
  runningAgentNames: string[];
  onClose: () => void;
  onSwitchToText: (draft?: string) => void;
}

type WaveVisualMode =
  | 'requesting'
  | 'listening'
  | 'muted'
  | 'thinking'
  | 'speaking'
  | 'paused'
  | 'error';

const BAR_BASE_WEIGHTS = [0.34, 0.56, 0.78, 0.94, 1.0, 0.94, 0.78, 0.56, 0.34];
const BAR_THINK_DELAYS_MS = [0, 110, 220, 330, 440, 330, 220, 110, 0];
const BAR_SPEAK_DELAYS_MS = [0, 160, 80, 240, 40, 210, 100, 190, 20];
const BAR_LISTEN_DELAYS_MS = [0, 220, 440, 660, 880, 660, 440, 220, 0];

function resolveWaveMode(voice: UseVoiceConversationResult): WaveVisualMode {
  const { status, muted, speechPaused } = voice.state;
  if (status === 'ERROR') return 'error';
  if (status === 'REQUESTING_MICROPHONE') return 'requesting';
  if (status === 'SUBMITTING' || status === 'AGENT_EXECUTION' || status === 'PROCESSING_SPEECH') {
    return 'thinking';
  }
  if (status === 'SPEAKING') return speechPaused ? 'paused' : 'speaking';
  if (status === 'INTERRUPTED') return 'paused';
  if (muted) return 'muted';
  return 'listening';
}

/**
 * Minimal, dark, waveform-first Advanced Voice Mode inspired by ChatGPT Voice.
 *
 * Reuses MediBridge's existing authenticated assistant pipeline, workflow SSE, consent controls,
 * and emergency screening. Raw microphone audio is never recorded or uploaded; `micLevel` and
 * `micBands` are sampled strictly in memory to drive the central audio waveform.
 */
export function AdvancedVoiceOverlay({
  open,
  voice,
  messages,
  runningAgentNames,
  onClose,
  onSwitchToText,
}: AdvancedVoiceOverlayProps) {
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [speakPulseActive, setSpeakPulseActive] = useState(false);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const {
    state,
    capabilities,
    isMicrophoneLive,
    micLevel,
    micBands,
    speechPulse,
    emergencyEscalation,
  } = voice;
  const { status, muted, speechPaused } = state;
  const waveMode = resolveWaveMode(voice);
  const selectedLanguage = getVoiceLanguage(state.language);
  const voiceCapability = capabilities.languages[state.language];
  const hasLiveMicSignal = waveMode === 'listening' && isMicrophoneLive && micLevel > 0.025;

  // Brief accent lift strictly on genuine TTS word/sentence boundary events while speaking.
  useEffect(() => {
    if (!open || speechPulse === 0 || status !== 'SPEAKING' || speechPaused) return;
    setSpeakPulseActive(true);
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = setTimeout(() => {
      setSpeakPulseActive(false);
      pulseTimerRef.current = null;
    }, 180);
    return () => {
      if (pulseTimerRef.current) {
        clearTimeout(pulseTimerRef.current);
        pulseTimerRef.current = null;
      }
    };
  }, [open, speechPulse, status, speechPaused]);

  // Auto-scroll optional transcript drawer when opened or new turns arrive.
  useEffect(() => {
    if (!open || !transcriptOpen) return;
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [open, transcriptOpen, messages.length, state.interimTranscript, state.transcript]);

  // Escape closes transcript first, otherwise exits voice mode; Space interrupts speaking.
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (transcriptOpen) {
          setTranscriptOpen(false);
        } else {
          onClose();
        }
        return;
      }
      if (
        event.code === 'Space' &&
        status === 'SPEAKING' &&
        !(event.target instanceof HTMLButtonElement) &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLSelectElement) &&
        !(event.target instanceof HTMLTextAreaElement)
      ) {
        event.preventDefault();
        voice.interruptAndListen();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, transcriptOpen, status, voice, onClose]);

  const statusLabel = useMemo(() => {
    switch (status) {
      case 'REQUESTING_MICROPHONE':
        return 'Connecting microphone…';
      case 'LISTENING':
        return muted ? 'Muted' : 'Listening';
      case 'PROCESSING_SPEECH':
      case 'SUBMITTING':
      case 'AGENT_EXECUTION':
        return 'Thinking';
      case 'SPEAKING':
        return speechPaused ? 'Paused' : 'Speaking';
      case 'INTERRUPTED':
        return 'Paused';
      case 'ERROR':
        return state.error?.code === 'unsupported-recognition'
          ? 'Voice mode unavailable in this browser'
          : 'Voice mode needs attention';
      default:
        return 'Starting…';
    }
  }, [status, muted, speechPaused, state.error?.code]);

  const statusDetail = useMemo(() => {
    if (status === 'ERROR') {
      return state.error?.message || 'Try again or continue in text chat.';
    }
    if (status === 'REQUESTING_MICROPHONE') {
      return 'Allow microphone access when prompted.';
    }
    if (status === 'SUBMITTING' || status === 'AGENT_EXECUTION') {
      if (runningAgentNames.length > 0) {
        return runningAgentNames.join(' · ');
      }
      return '';
    }
    if (status === 'SPEAKING') {
      return speechPaused ? 'Tap waveform to resume' : 'Tap waveform to interrupt';
    }
    if (status === 'INTERRUPTED') {
      return state.notice || 'Tap waveform to resume listening';
    }
    if (muted && state.sessionActive) {
      return 'Tap microphone to unmute';
    }
    return '';
  }, [status, muted, speechPaused, state.error?.message, state.notice, state.sessionActive, runningAgentNames]);

  const handleWaveformClick = () => {
    if (status === 'SPEAKING') {
      voice.interruptAndListen();
      return;
    }
    if (status === 'INTERRUPTED') {
      voice.resumeAfterInterrupt();
      return;
    }
    if (status === 'LISTENING' && muted) {
      voice.toggleMute();
      return;
    }
    if (status === 'ERROR' && state.error?.recoverable && capabilities.recognitionSupported) {
      voice.retryListening();
    }
  };

  const waveformAriaLabel =
    status === 'SPEAKING'
      ? 'Interrupt assistant and resume listening'
      : status === 'INTERRUPTED'
        ? 'Resume listening'
        : status === 'LISTENING' && muted
          ? 'Unmute microphone'
          : status === 'ERROR' && state.error?.recoverable
            ? 'Retry voice mode'
            : `Audio waveform: ${statusLabel}`;

  const barHeightsPx = useMemo(() => {
    return BAR_BASE_WEIGHTS.map((weight, index) => {
      if (waveMode === 'muted' || waveMode === 'paused' || waveMode === 'error') {
        return 10 + Math.round(weight * 6);
      }
      if (waveMode === 'requesting') {
        return 18 + Math.round(weight * 26);
      }
      if (waveMode === 'thinking') {
        return 22 + Math.round(weight * 58);
      }
      if (waveMode === 'speaking') {
        const boost = speakPulseActive ? 1.24 : 1.0;
        return Math.min(132, Math.round((30 + weight * 74) * boost));
      }
      // Listening: react directly to real microphone FFT bands + RMS level.
      const bandEnergy = micBands[index] ?? 0;
      const energy = Math.max(micLevel * 0.72, bandEnergy);
      const resting = 16 + weight * 20;
      const reactive = energy * (42 + weight * 92);
      return Math.min(144, Math.round(resting + reactive));
    });
  }, [waveMode, micBands, micLevel, speakPulseActive]);

  const barColorClass = useMemo(() => {
    switch (waveMode) {
      case 'speaking':
        return 'bg-gradient-to-t from-teal-500 via-teal-300 to-white';
      case 'thinking':
      case 'requesting':
        return 'bg-gradient-to-t from-sky-600/80 via-sky-300 to-teal-200';
      case 'muted':
        return 'bg-slate-600';
      case 'paused':
        return 'bg-amber-400/75';
      case 'error':
        return 'bg-red-400/75';
      default:
        return hasLiveMicSignal
          ? 'bg-gradient-to-t from-teal-500 via-emerald-300 to-teal-50'
          : 'bg-gradient-to-t from-teal-600/80 via-teal-300/90 to-teal-100/90';
    }
  }, [waveMode, hasLiveMicSignal]);

  const busy =
    status === 'REQUESTING_MICROPHONE' || status === 'SUBMITTING' || status === 'AGENT_EXECUTION';
  const voiceAvailabilityHint =
    voiceCapability.synthesisVoice === 'missing'
      ? `No ${selectedLanguage.label} voice installed on this device`
      : null;

  const micDotLabel = isMicrophoneLive
    ? 'Mic on'
    : muted && state.sessionActive
      ? 'Mic muted'
      : status === 'SPEAKING'
        ? 'Speaking'
        : status === 'SUBMITTING' || status === 'AGENT_EXECUTION'
          ? 'Thinking'
          : 'Mic off';

  const micDotClass = isMicrophoneLive
    ? 'bg-emerald-400'
    : muted && state.sessionActive
      ? 'bg-slate-400'
      : status === 'SPEAKING'
        ? 'bg-teal-300'
        : status === 'SUBMITTING' || status === 'AGENT_EXECUTION'
          ? 'bg-sky-400'
          : 'bg-slate-500';

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="MediBridge Voice Mode"
      data-testid="advanced-voice-overlay"
      data-status={status}
      className="fixed inset-0 z-[70] flex flex-col overflow-hidden bg-[#060d17] text-white"
      style={{
        background:
          'radial-gradient(ellipse at 50% 48%, rgba(13, 148, 136, 0.14) 0%, rgba(7, 17, 30, 0.96) 58%, rgba(4, 10, 18, 1) 100%)',
      }}
    >
      {/* Minimal Top Bar: Small MediBridge Branding + Language + Optional Transcript */}
      <header className="relative z-10 flex shrink-0 items-center justify-between gap-3 px-5 py-4 sm:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <BrandLogo to="" theme="dark" className="origin-left scale-[0.82]" />
          <span
            data-testid="advanced-voice-mic-badge"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-slate-300"
          >
            <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
              {isMicrophoneLive && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:hidden" />
              )}
              <span className={cn('relative inline-flex h-1.5 w-1.5 rounded-full', micDotClass)} />
            </span>
            {micDotLabel}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <label className="relative inline-flex h-8 items-center rounded-full border border-white/10 bg-white/[0.05] px-2.5 text-xs text-slate-200 transition-colors hover:bg-white/10">
            <Globe2 className="mr-1.5 h-3.5 w-3.5 shrink-0 text-teal-400" aria-hidden="true" />
            <span className="sr-only">Voice language</span>
            <select
              aria-label="Voice language"
              value={state.language}
              disabled={busy}
              onChange={(event) => {
                const next = event.target.value;
                if (next === 'en-IN' || next === 'hi-IN' || next === 'te-IN') {
                  voice.setLanguage(next as VoiceLanguageCode);
                }
              }}
              className="cursor-pointer bg-transparent pr-1 text-xs font-medium text-slate-100 outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
              {VOICE_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code} className="bg-[#0b1829] text-white">
                  {lang.nativeLabel} · {lang.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => setTranscriptOpen((prev) => !prev)}
            aria-expanded={transcriptOpen}
            aria-label={transcriptOpen ? 'Hide transcript' : 'Show transcript'}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400',
              transcriptOpen
                ? 'border-teal-400/50 bg-teal-500/20 text-teal-100'
                : 'border-white/10 bg-white/[0.05] text-slate-300 hover:bg-white/10 hover:text-white',
            )}
          >
            <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Transcript</span>
          </button>
        </div>
      </header>

      {/* Safety-Critical Emergency Escalation Banner (real backend response only) */}
      {emergencyEscalation && (
        <div
          role="alert"
          data-testid="advanced-voice-emergency-banner"
          className="relative z-10 mx-auto mt-1 w-full max-w-xl px-5"
        >
          <div className="flex items-start gap-3 rounded-2xl border border-red-400/40 bg-red-950/75 px-4 py-3 text-red-50 backdrop-blur-md">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-300" aria-hidden="true" />
            <p className="flex-1 text-xs leading-relaxed">
              {emergencyEscalation.guidance || emergencyEscalation.summary}
            </p>
            <button
              type="button"
              onClick={() => onSwitchToText()}
              className="shrink-0 rounded-full border border-red-300/35 px-2.5 py-1 text-[11px] font-medium text-red-100 hover:bg-red-500/30"
            >
              Details
            </button>
          </div>
        </div>
      )}

      {/* Centre Stage: Minimal Dynamic Audio Waveform + Optional Slide-Over Transcript */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <main className="flex flex-1 flex-col items-center justify-center px-6">
          <button
            type="button"
            onClick={handleWaveformClick}
            aria-label={waveformAriaLabel}
            data-testid="advanced-voice-waveform"
            data-mode={waveMode}
            data-mic-level={micLevel.toFixed(2)}
            className="group relative flex h-44 w-full max-w-sm items-center justify-center gap-2.5 rounded-3xl px-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60 sm:h-48 sm:gap-3"
          >
            {/* Subtle state glow behind the bars */}
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute inset-x-10 h-20 rounded-full blur-3xl transition-all duration-500',
                waveMode === 'speaking'
                  ? 'bg-teal-400/25'
                  : waveMode === 'thinking' || waveMode === 'requesting'
                    ? 'bg-sky-400/20'
                    : waveMode === 'error'
                      ? 'bg-red-500/20'
                      : waveMode === 'muted'
                        ? 'bg-transparent'
                        : hasLiveMicSignal
                          ? 'bg-emerald-400/25'
                          : 'bg-teal-500/15',
              )}
              style={
                hasLiveMicSignal
                  ? { transform: `scale(${1 + Math.min(0.6, micLevel * 0.7)})` }
                  : undefined
              }
            />

            {barHeightsPx.map((heightPx, index) => {
              const animateClass =
                waveMode === 'thinking' || waveMode === 'requesting'
                  ? 'voice-wave-think'
                  : waveMode === 'speaking'
                    ? 'voice-wave-speak'
                    : waveMode === 'listening' && !hasLiveMicSignal
                      ? 'voice-wave-listen'
                      : '';
              const delayMs =
                waveMode === 'thinking' || waveMode === 'requesting'
                  ? BAR_THINK_DELAYS_MS[index]
                  : waveMode === 'speaking'
                    ? BAR_SPEAK_DELAYS_MS[index]
                    : BAR_LISTEN_DELAYS_MS[index];

              return (
                <span
                  key={index}
                  aria-hidden="true"
                  data-testid="voice-waveform-bar"
                  className={cn(
                    'relative w-2.5 rounded-full transition-[height,opacity,background] duration-100 ease-out sm:w-3',
                    barColorClass,
                    animateClass,
                  )}
                  style={{
                    height: `${heightPx}px`,
                    ...(animateClass ? { animationDelay: `${delayMs}ms` } : {}),
                  }}
                />
              );
            })}
          </button>

          {/* Clean State Label */}
          <div
            className="mt-6 flex min-h-[3.25rem] max-w-md flex-col items-center gap-1.5 text-center"
            aria-live="polite"
            data-testid="advanced-voice-status"
          >
            <p
              className={cn(
                'text-base font-medium tracking-wide transition-colors sm:text-lg',
                waveMode === 'error'
                  ? 'text-red-300'
                  : waveMode === 'muted'
                    ? 'text-slate-400'
                    : 'text-slate-100',
              )}
            >
              {statusLabel}
            </p>
            {statusDetail && (
              <p className="line-clamp-2 text-xs text-slate-400">{statusDetail}</p>
            )}
          </div>

          {/* Subtle non-blocking notice (e.g., TTS fallback, hidden tab resume) */}
          {state.notice && status !== 'INTERRUPTED' && (
            <div
              role="status"
              data-testid="advanced-voice-notice"
              className="mt-4 flex max-w-md items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-3.5 py-1.5 text-xs text-slate-300"
            >
              <span className="line-clamp-2">{state.notice}</span>
              <button
                type="button"
                onClick={voice.clearNotice}
                aria-label="Dismiss notice"
                className="shrink-0 rounded-full p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {voiceAvailabilityHint && !state.notice && status !== 'ERROR' && (
            <p className="mt-3 text-[11px] text-slate-500">{voiceAvailabilityHint}</p>
          )}

          {/* Error Recovery Actions */}
          {status === 'ERROR' && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              {state.error?.recoverable && capabilities.recognitionSupported && (
                <button
                  type="button"
                  onClick={voice.retryListening}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-teal-500 px-5 text-sm font-medium text-white transition-colors hover:bg-teal-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Try again
                </button>
              )}
              <button
                type="button"
                onClick={() => onSwitchToText(state.transcript || undefined)}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-5 text-sm font-medium text-slate-100 transition-colors hover:bg-white/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
              >
                Continue in text chat
              </button>
            </div>
          )}
        </main>

        {/* Optional Slide-Over Transcript Drawer (hidden by default) */}
        {transcriptOpen && (
          <aside
            aria-label="Voice conversation transcript"
            data-testid="advanced-voice-transcript-drawer"
            className="absolute inset-y-0 right-0 z-20 flex w-full max-w-sm flex-col border-l border-white/10 bg-[#081220]/95 backdrop-blur-xl sm:static sm:w-96"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Transcript
              </span>
              <button
                type="button"
                onClick={() => setTranscriptOpen(false)}
                aria-label="Close transcript"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
              {messages.length === 0 && !state.interimTranscript && !state.transcript && (
                <p className="py-6 text-center text-xs text-slate-500">
                  Your conversation will appear here as you speak.
                </p>
              )}

              {messages.map((message) => (
                <div
                  key={message.id}
                  className={cn('flex', message.role === 'USER' ? 'justify-end' : 'justify-start')}
                >
                  <div
                    className={cn(
                      'max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed',
                      message.role === 'USER'
                        ? 'rounded-br-sm bg-teal-600/90 text-white'
                        : 'rounded-bl-sm border border-white/10 bg-white/[0.06] text-slate-100',
                    )}
                  >
                    {message.content}
                  </div>
                </div>
              ))}

              {(state.transcript || state.interimTranscript) &&
                (status === 'LISTENING' || status === 'PROCESSING_SPEECH') && (
                  <div className="flex justify-end">
                    <div className="max-w-[88%] rounded-2xl rounded-br-sm border border-teal-400/30 bg-teal-500/15 px-3.5 py-2.5 text-xs italic leading-relaxed text-teal-100">
                      {state.transcript && <span>{state.transcript} </span>}
                      {state.interimTranscript}
                    </div>
                  </div>
                )}

              <div ref={transcriptEndRef} />
            </div>

            <div className="shrink-0 border-t border-white/10 px-4 py-3 text-[11px] text-slate-400">
              <p className="flex items-start gap-1.5 leading-snug text-slate-500">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-500" aria-hidden="true" />
                <span>
                  No raw audio is recorded or stored by MediBridge ({selectedLanguage.label}).
                </span>
              </p>
            </div>
          </aside>
        )}
      </div>

      {/* Essential Bottom Controls ONLY: Mute/Unmute & End Conversation */}
      <footer className="relative z-10 flex shrink-0 flex-col items-center justify-center px-6 pb-9 pt-4">
        <div className="flex items-center justify-center gap-6">
          <button
            type="button"
            onClick={voice.toggleMute}
            disabled={!state.sessionActive || status === 'REQUESTING_MICROPHONE'}
            aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
            aria-pressed={muted}
            data-testid="advanced-voice-mute-button"
            className={cn(
              'flex h-16 w-16 items-center justify-center rounded-full border transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 disabled:cursor-not-allowed disabled:opacity-40',
              muted
                ? 'border-white/25 bg-white text-slate-900 hover:bg-slate-100'
                : 'border-white/15 bg-white/[0.08] text-white hover:bg-white/15',
            )}
          >
            {muted ? (
              <MicOff className="h-6 w-6" aria-hidden="true" />
            ) : (
              <Mic className="h-6 w-6" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="End conversation"
            data-testid="advanced-voice-end-button"
            className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600 text-white shadow-lg shadow-red-950/40 transition-colors duration-200 hover:bg-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
          >
            <PhoneOff className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>
      </footer>
    </div>
  );
}
