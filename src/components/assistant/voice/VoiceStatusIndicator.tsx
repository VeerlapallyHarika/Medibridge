import { AlertTriangle, Loader2, Mic, PauseCircle, Volume2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  getVoiceStatusMessage,
  type VoiceSessionStatus,
} from '@/services/voice/voiceSessionMachine';

export interface VoiceStatusIndicatorProps {
  status: VoiceSessionStatus;
  isMicrophoneLive?: boolean;
  speechPaused?: boolean;
  className?: string;
}

interface StatusStyle {
  container: string;
  dot: string;
  icon: typeof Mic;
  label: string;
}

const STATUS_STYLES: Record<VoiceSessionStatus, StatusStyle> = {
  IDLE: {
    container: 'border-border bg-slate-50 text-navy-700',
    dot: 'bg-slate-400',
    icon: Mic,
    label: 'Voice mode is off',
  },
  REQUESTING_MICROPHONE: {
    container: 'border-sky-200 bg-sky-50 text-sky-800',
    dot: 'bg-sky-500',
    icon: Loader2,
    label: 'Waiting for microphone permission...',
  },
  LISTENING: {
    container: 'border-teal-200 bg-teal-50 text-teal-900',
    dot: 'bg-teal-600',
    icon: Mic,
    label: 'Listening to you...',
  },
  PROCESSING_SPEECH: {
    container: 'border-teal-200 bg-teal-50 text-teal-900',
    dot: 'bg-teal-600',
    icon: Loader2,
    label: 'Finishing your utterance...',
  },
  TRANSCRIPT_REVIEW: {
    container: 'border-amber-200 bg-amber-50 text-amber-900',
    dot: 'bg-amber-500',
    icon: Mic,
    label: 'Reviewing transcription...',
  },
  SUBMITTING: {
    container: 'border-sky-200 bg-sky-50 text-sky-900',
    dot: 'bg-sky-500',
    icon: Loader2,
    label: 'Sending to MediBridge...',
  },
  AGENT_EXECUTION: {
    container: 'border-sky-200 bg-sky-50 text-sky-900',
    dot: 'bg-sky-500',
    icon: Loader2,
    label: 'Agents are working...',
  },
  SPEAKING: {
    container: 'border-navy-200 bg-navy-50 text-navy-900',
    dot: 'bg-navy-700',
    icon: Volume2,
    label: 'Speaking response...',
  },
  INTERRUPTED: {
    container: 'border-amber-200 bg-amber-50 text-amber-900',
    dot: 'bg-amber-500',
    icon: PauseCircle,
    label: 'Interrupted',
  },
  ERROR: {
    container: 'border-red-200 bg-red-50 text-red-800',
    dot: 'bg-red-500',
    icon: AlertTriangle,
    label: 'Voice mode needs attention',
  },
};

/**
 * Visible state indicator, including an explicit microphone-active signal so the patient always
 * knows when speech capture is active. Status changes are announced politely to screen readers.
 */
export function VoiceStatusIndicator({
  status,
  isMicrophoneLive = false,
  speechPaused = false,
  className,
}: VoiceStatusIndicatorProps) {
  const style = STATUS_STYLES[status];
  const Icon = style.icon;
  const label = speechPaused && status === 'SPEAKING' ? 'Response paused' : style.label;
  const busy = status === 'REQUESTING_MICROPHONE' || status === 'PROCESSING_SPEECH' ||
    status === 'SUBMITTING' || status === 'AGENT_EXECUTION';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`Voice status: ${label}`}
      className={cn('flex flex-wrap items-center gap-1.5', className)}
      data-testid="voice-status-indicator"
      data-status={status}
    >
      <span
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
          style.container,
        )}
      >
        <Icon
          className={cn('h-3 w-3 shrink-0', busy && 'animate-spin')}
          aria-hidden="true"
        />
        <span>{label}</span>
      </span>
      {isMicrophoneLive && (
        <span
          className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-red-700"
          data-testid="voice-mic-indicator"
        >
          <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-70 motion-reduce:hidden" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-red-600" />
          </span>
          Mic on
        </span>
      )}
      {isMicrophoneLive && (
        <span className="sr-only">
          Microphone is active. Speech is processed by your browser's speech engine.
        </span>
      )}
    </div>
  );
}

export { getVoiceStatusMessage };
