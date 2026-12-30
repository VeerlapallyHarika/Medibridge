import { Mic, MicOff, PhoneOff, RotateCcw, Square } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { UseVoiceConversationResult } from '@/hooks/useVoiceConversation';
import { VOICE_LANGUAGES, type VoiceLanguageCode } from '@/services/voice/voiceTypes';

export interface InlineVoiceBarProps {
  voice: UseVoiceConversationResult;
  runningAgentNames: string[];
  className?: string;
}

const MINI_WEIGHTS = [0.45, 0.78, 1.0, 0.78, 0.45];

/**
 * Compact, single-row inline voice indicator rendered inside the existing chat composer only
 * while voice mode is active. No modal, overlay, popup, orb, or separate recording panel.
 *
 * All audio levels (`micLevel` / `micBands`) come from the in-memory Web Audio analyser;
 * `runningAgentNames` comes strictly from live backend workflow SSE/polling.
 */
export function InlineVoiceBar({ voice, runningAgentNames, className }: InlineVoiceBarProps) {
  const { state, capabilities, isMicrophoneLive, micLevel, micBands } = voice;
  const { status, muted, speechPaused, interimTranscript, error, notice } = state;

  if (!state.sessionActive) return null;

  const isThinking =
    status === 'PROCESSING_SPEECH' || status === 'SUBMITTING' || status === 'AGENT_EXECUTION';
  const isSpeaking = status === 'SPEAKING' && !speechPaused;
  const isError = status === 'ERROR';
  const isInterrupted = status === 'INTERRUPTED' || (status === 'SPEAKING' && speechPaused);
  const hasLiveMic = status === 'LISTENING' && isMicrophoneLive && micLevel > 0.025;
  const busy = status === 'REQUESTING_MICROPHONE' || status === 'SUBMITTING' || status === 'AGENT_EXECUTION';

  const statusText = (() => {
    if (isError) return error?.message || 'Voice mode needs attention.';
    if (status === 'REQUESTING_MICROPHONE') return 'Requesting microphone…';
    if (isThinking) {
      return runningAgentNames.length > 0
        ? `Thinking · ${runningAgentNames.join(', ')}`
        : 'Thinking…';
    }
    if (isSpeaking) return 'Speaking…';
    if (isInterrupted) return notice || 'Paused — tap resume or type below';
    if (muted) return 'Microphone muted';
    if (interimTranscript) return interimTranscript;
    return 'Listening…';
  })();

  const barHeightsPx = MINI_WEIGHTS.map((weight, i) => {
    if (isError || muted || isInterrupted) return 4;
    if (status === 'REQUESTING_MICROPHONE') return 6 + Math.round(weight * 6);
    if (isThinking) return 5 + Math.round(weight * 10);
    if (isSpeaking) return 6 + Math.round(weight * 12);
    const band = micBands[(i * 2) % micBands.length] ?? 0;
    const energy = Math.max(micLevel * 0.75, band);
    return Math.min(18, Math.round(4 + weight * 4 + energy * (6 + weight * 8)));
  });

  const barColor = isError
    ? 'bg-red-500'
    : muted
      ? 'bg-slate-400'
      : isInterrupted
        ? 'bg-amber-500'
        : isThinking
          ? 'bg-sky-500'
          : isSpeaking
            ? 'bg-navy-700'
            : 'bg-teal-600';

  const dotColor = isError
    ? 'bg-red-500'
    : muted
      ? 'bg-slate-400'
      : isThinking
        ? 'bg-sky-500'
        : isSpeaking
          ? 'bg-navy-700'
          : isMicrophoneLive
            ? 'bg-emerald-500'
            : 'bg-slate-400';

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="inline-voice-bar"
      data-status={status}
      data-muted={muted ? 'true' : 'false'}
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs',
        isError
          ? 'border-red-200 bg-red-50/70 text-red-800'
          : isThinking
            ? 'border-sky-200/80 bg-sky-50/50 text-sky-900'
            : isSpeaking
              ? 'border-navy-200/80 bg-navy-50/50 text-navy-900'
              : 'border-teal-200/70 bg-teal-50/45 text-teal-950',
        className,
      )}
    >
      {/* Left: Tiny live indicator + waveform + inline status / interim text */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
          {isMicrophoneLive && (
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:hidden" />
          )}
          <span className={cn('relative inline-flex h-2 w-2 rounded-full', dotColor)} />
        </span>

        <div
          aria-hidden="true"
          data-testid="inline-voice-waveform"
          data-mic-level={micLevel.toFixed(2)}
          className="flex h-5 shrink-0 items-center gap-[2px]"
        >
          {barHeightsPx.map((height, idx) => (
            <span
              key={idx}
              className={cn(
                'w-[2.5px] rounded-full transition-[height] duration-100 ease-out',
                barColor,
                isThinking
                  ? 'voice-wave-think'
                  : isSpeaking
                    ? 'voice-wave-speak'
                    : status === 'LISTENING' && !muted && !hasLiveMic
                      ? 'voice-wave-listen'
                      : '',
              )}
              style={{
                height: `${height}px`,
                animationDelay: `${idx * 90}ms`,
              }}
            />
          ))}
        </div>

        <span
          className={cn(
            'min-w-0 truncate font-medium',
            interimTranscript && status === 'LISTENING' && !muted && 'italic font-normal text-navy-800',
          )}
        >
          {statusText}
        </span>

        {isError && error?.recoverable && capabilities.recognitionSupported && (
          <button
            type="button"
            onClick={voice.retryListening}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-red-300 bg-white px-2 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-50"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Retry
          </button>
        )}

        {isInterrupted && (
          <button
            type="button"
            onClick={status === 'SPEAKING' ? voice.resumeSpeech : voice.resumeAfterInterrupt}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-teal-300 bg-white px-2 py-0.5 text-[11px] font-medium text-teal-800 hover:bg-teal-50"
          >
            Resume
          </button>
        )}
      </div>

      {/* Right: Compact language selector + Interrupt (when speaking) + Mute + End */}
      <div className="flex shrink-0 items-center gap-1">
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
          className="h-7 rounded-md border border-border/80 bg-white px-1.5 text-[11px] font-medium text-navy-800 outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:opacity-50"
        >
          {VOICE_LANGUAGES.map((lang) => (
            <option key={lang.code} value={lang.code}>
              {lang.nativeLabel}
            </option>
          ))}
        </select>

        {isSpeaking && (
          <button
            type="button"
            onClick={voice.interruptAndListen}
            aria-label="Interrupt speech and listen"
            title="Interrupt and speak"
            data-testid="inline-voice-interrupt-button"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-navy-200 bg-white px-2 text-[11px] font-medium text-navy-800 transition-colors hover:bg-navy-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
          >
            <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
            <span>Stop</span>
          </button>
        )}

        <button
          type="button"
          onClick={voice.toggleMute}
          disabled={status === 'REQUESTING_MICROPHONE'}
          aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
          aria-pressed={muted}
          title={muted ? 'Unmute microphone' : 'Mute microphone'}
          data-testid="inline-voice-mute-button"
          className={cn(
            'flex h-7 w-7 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:opacity-45',
            muted
              ? 'border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200'
              : 'border-border/80 bg-white text-navy-700 hover:bg-slate-100',
          )}
        >
          {muted ? (
            <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Mic className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={voice.endSession}
          aria-label="End voice mode"
          title="End voice mode"
          data-testid="inline-voice-end-button"
          className="flex h-7 w-7 items-center justify-center rounded-md border border-red-200 bg-white text-red-600 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
        >
          <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
