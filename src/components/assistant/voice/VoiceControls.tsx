import {
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Square,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { UseVoiceConversationResult } from '@/hooks/useVoiceConversation';

export interface VoiceControlsProps {
  voice: UseVoiceConversationResult;
  /** Disable starting a new session (for example while the assistant status is loading). */
  disabled?: boolean;
}

/**
 * Status-specific voice controls. Every control maps to one explicit action in the state machine;
 * duplicate submits are guarded in the hook/reducer so repeated clicks cannot send twice.
 */
export function VoiceControls({ voice, disabled = false }: VoiceControlsProps) {
  const { state, capabilities } = voice;
  const status = state.status;
  const canReplay = Boolean(state.lastAssistantText && capabilities.synthesisSupported);

  if (!state.sessionActive) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-9 gap-1.5 rounded-full px-4 text-xs"
          onClick={() => void voice.startSession()}
          disabled={disabled || !capabilities.recognitionSupported}
        >
          <Mic className="h-4 w-4" aria-hidden="true" />
          Start voice
        </Button>
        {!capabilities.recognitionSupported && (
          <span className="text-[11px] text-muted-foreground">
            Voice input is unavailable in this browser — text chat still works.
          </span>
        )}
      </div>
    );
  }

  if (status === 'REQUESTING_MICROPHONE') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 gap-1.5 rounded-full text-xs"
          disabled
        >
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Waiting for microphone permission...
        </Button>
      </div>
    );
  }

  if (status === 'LISTENING') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 gap-1.5 rounded-full border-teal-300 bg-white text-xs text-teal-900 hover:bg-teal-50"
          onClick={voice.stopListening}
        >
          <MicOff className="h-4 w-4" aria-hidden="true" />
          Stop &amp; review
        </Button>
        {canReplay && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-9 gap-1.5 rounded-full text-xs text-navy-700"
            onClick={voice.replaySpeech}
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            Replay last reply
          </Button>
        )}
      </div>
    );
  }

  if (status === 'PROCESSING_SPEECH') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 gap-1.5 rounded-full text-xs"
          onClick={voice.stopListening}
        >
          <MicOff className="h-4 w-4" aria-hidden="true" />
          Review now
        </Button>
      </div>
    );
  }

  if (status === 'SUBMITTING' || status === 'AGENT_EXECUTION') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 gap-1.5 rounded-full border-red-200 bg-red-50 text-xs text-red-700 hover:bg-red-100"
          onClick={() => void voice.cancelActiveRun()}
          disabled={voice.isCancellingRun}
        >
          {voice.isCancellingRun ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <XCircle className="h-4 w-4" aria-hidden="true" />
          )}
          {voice.isCancellingRun ? 'Cancelling…' : 'Cancel request'}
        </Button>
      </div>
    );
  }

  if (status === 'SPEAKING') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-9 gap-1.5 rounded-full text-xs"
          onClick={voice.interruptAndListen}
        >
          <Mic className="h-4 w-4" aria-hidden="true" />
          Interrupt &amp; speak
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 gap-1.5 rounded-full text-xs"
          onClick={state.speechPaused ? voice.resumeSpeech : voice.pauseSpeech}
        >
          {state.speechPaused ? (
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {state.speechPaused ? 'Resume' : 'Pause'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 gap-1.5 rounded-full text-xs"
          onClick={voice.stopSpeaking}
        >
          <Square className="h-3 w-3 fill-current" aria-hidden="true" />
          Stop speaking
        </Button>
      </div>
    );
  }

  if (status === 'INTERRUPTED') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-9 gap-1.5 rounded-full text-xs"
          onClick={voice.resumeAfterInterrupt}
        >
          <Mic className="h-4 w-4" aria-hidden="true" />
          Continue listening
        </Button>
        {canReplay && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9 gap-1.5 rounded-full text-xs"
            onClick={voice.replaySpeech}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Replay response
          </Button>
        )}
      </div>
    );
  }

  if (status === 'ERROR') {
    // Error recovery ("Try again" and "Switch to text chat") is rendered in the panel's error alert
    // so each recovery action appears once and has an accessible description.
    return null;
  }

  if (canReplay) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-9 gap-1.5 rounded-full text-xs text-navy-700"
          onClick={voice.replaySpeech}
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          Replay last reply
        </Button>
      </div>
    );
  }

  return null;
}
