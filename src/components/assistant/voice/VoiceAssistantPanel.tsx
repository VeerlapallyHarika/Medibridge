import {
  AlertTriangle,
  Info,
  Mic,
  PhoneOff,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import type { UseVoiceConversationResult } from '@/hooks/useVoiceConversation';
import { VoiceControls } from './VoiceControls';
import { VoiceLanguageSelector } from './VoiceLanguageSelector';
import { VoiceStatusIndicator } from './VoiceStatusIndicator';
import { VoiceTranscript } from './VoiceTranscript';
import { VoiceWaveform } from './VoiceWaveform';

export interface VoiceAssistantPanelProps {
  voice: UseVoiceConversationResult;
  /** Optional legacy prop kept for API compatibility; no visible Allow AI UI is rendered. */
  aiConsentGranted?: boolean;
  /** Falls back to the existing text composer, optionally pre-filling the shown transcript. */
  onUseTextChat: (text?: string) => void;
  /** Closes the voice panel; only provided while no voice session is active. */
  onClose?: () => void;
  /** Prevents starting a session while another assistant request is in flight. */
  startDisabled?: boolean;
  className?: string;
}

const BUSY_STATUSES = new Set(['REQUESTING_MICROPHONE', 'SUBMITTING', 'AGENT_EXECUTION']);

/**
 * Advanced multilingual voice input/output layered on top of the existing patient Health
 * Assistant. The panel never submits on its own: submissions always flow through the page's
 * existing consent-aware `sendMessage` pipeline and appear in the normal conversation history.
 */
export function VoiceAssistantPanel({
  voice,
  onUseTextChat,
  onClose,
  startDisabled = false,
  className,
}: VoiceAssistantPanelProps) {
  const { state, capabilities } = voice;
  const status = state.status;
  const active = state.sessionActive;
  const busy = BUSY_STATUSES.has(status);
  const isListening = status === 'LISTENING' || status === 'PROCESSING_SPEECH';
  const isSpeaking = status === 'SPEAKING';
  const waveformVariant = isSpeaking
    ? state.speechPaused
      ? 'paused'
      : 'speaking'
    : isListening
      ? 'listening'
      : 'idle';
  const waveformActive = isListening || (isSpeaking && !state.speechPaused);
  const error = state.error;
  const silenceOptions = Array.from(
    new Set([1000, 1500, 2500, 4000, state.handsFreeSilenceMs]),
  ).sort((a, b) => a - b);

  return (
    <section
      aria-label="Voice assistant"
      className={cn(
        'rounded-2xl border bg-white p-3 shadow-soft sm:p-4',
        active ? 'border-teal-300/80 ring-1 ring-teal-500/10' : 'border-border',
        className,
      )}
      data-testid="voice-assistant-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <div
            className={cn(
              'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
              active ? 'bg-teal-600 text-white' : 'bg-teal-50 text-teal-700',
            )}
          >
            <Mic className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-semibold text-navy-900">Voice assistant</h2>
            <VoiceStatusIndicator
              status={status}
              isMicrophoneLive={voice.isMicrophoneLive}
              speechPaused={state.speechPaused}
            />
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {active && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 px-2.5 text-xs text-navy-700 hover:bg-red-50 hover:text-red-700"
              onClick={voice.endSession}
            >
              <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
              End voice
            </Button>
          )}
          {!active && onClose && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={onClose}
              aria-label="Close voice assistant"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      <div className="mt-3 space-y-2.5">
        {!capabilities.recognitionSupported && (
          <Alert className="border-amber-200 bg-amber-50 py-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
            <AlertTitle className="text-xs text-amber-900">
              Speech recognition is not supported in this browser
            </AlertTitle>
            <AlertDescription className="text-[11px] leading-snug text-amber-900">
              Voice input is unavailable here. Text chat works normally, or try a current version
              of Chrome or Edge.{' '}
              <button
                type="button"
                className="font-semibold underline underline-offset-2 hover:text-amber-950"
                onClick={() => onUseTextChat()}
              >
                Switch to text chat
              </button>
            </AlertDescription>
          </Alert>
        )}

        {active &&
          error &&
          error.code !== 'unsupported-recognition' &&
          (error.code !== 'submit-failed' || state.transcript.trim().length === 0) && (
          <Alert variant="destructive" className="py-2.5" role="alert">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <AlertTitle className="text-xs">Voice mode needs attention</AlertTitle>
            <AlertDescription className="space-y-2 text-[11px] leading-snug">
              <p>{error.message}</p>
              <div className="flex flex-wrap gap-2">
                {error.recoverable && capabilities.recognitionSupported && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 bg-white px-2.5 text-[11px]"
                    onClick={voice.retryListening}
                  >
                    Try again
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 bg-white px-2.5 text-[11px]"
                  onClick={() => onUseTextChat(state.transcript || undefined)}
                >
                  Switch to text chat
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {state.notice && (
          <div
            role="status"
            data-testid="voice-notice"
            className="flex items-start justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-2 text-[11px] leading-snug text-sky-900"
          >
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{state.notice}</span>
            </div>
            <button
              type="button"
              className="shrink-0 rounded p-0.5 hover:bg-sky-100"
              onClick={voice.clearNotice}
              aria-label="Dismiss voice notice"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
          <VoiceLanguageSelector
            value={state.language}
            onChange={voice.setLanguage}
            capabilities={capabilities}
            disabled={busy}
          />
          <div className="flex items-center justify-end sm:pt-5">
            <VoiceWaveform active={waveformActive} variant={waveformVariant} />
          </div>
        </div>

        <VoiceTranscript
          state={state}
          onEdit={voice.editTranscript}
          onConfirm={voice.confirmTranscript}
          onCancelReview={voice.cancelReview}
          onStopListening={voice.stopListening}
          onUseTextChat={onUseTextChat}
        />

        <VoiceControls voice={voice} disabled={busy || startDisabled} />

        <div className="grid gap-2.5 rounded-xl border border-border/70 bg-slate-50/70 p-2.5 sm:grid-cols-2">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <Label htmlFor="voice-speak-replies" className="text-xs font-medium text-navy-900">
                Speak replies aloud
              </Label>
              <p className="text-[11px] leading-snug text-muted-foreground">
                {capabilities.synthesisSupported
                  ? 'Reads only the final assistant response, never workflow data.'
                  : 'Spoken replies are not supported in this browser. Responses remain text.'}
              </p>
            </div>
            <Switch
              id="voice-speak-replies"
              checked={state.speakResponses && capabilities.synthesisSupported}
              onCheckedChange={voice.setSpeakResponses}
              disabled={!capabilities.synthesisSupported || busy}
              aria-label="Speak assistant replies aloud"
            />
          </div>

          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <Label htmlFor="voice-hands-free" className="text-xs font-medium text-navy-900">
                Hands-free auto-send
              </Label>
              <p className="text-[11px] leading-snug text-muted-foreground">
                Off by default. You review and confirm each transcript before it is sent unless
                this is on.
              </p>
            </div>
            <Switch
              id="voice-hands-free"
              checked={state.handsFree}
              onCheckedChange={voice.setHandsFree}
              disabled={busy}
              aria-label="Hands-free auto-send after silence"
            />
          </div>

          {state.handsFree && (
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <Label
                htmlFor="voice-hands-free-delay"
                className="text-[11px] font-medium text-navy-800"
              >
                Auto-send after silence
              </Label>
              <select
                id="voice-hands-free-delay"
                value={state.handsFreeSilenceMs}
                onChange={(event) => voice.setHandsFreeSilenceMs(Number(event.target.value))}
                disabled={busy}
                className="h-8 rounded-lg border border-input bg-white px-2 text-xs text-navy-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              >
                {silenceOptions.map((ms) => (
                  <option key={ms} value={ms}>
                    {(ms / 1000).toFixed(1)} seconds
                  </option>
                ))}
              </select>
              <p className="w-full text-[11px] leading-snug text-muted-foreground">
                Hands-free sends only a final transcript after a silence countdown, never partial
                speech. Speaking again cancels the countdown; low-confidence transcripts always
                wait for manual review.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
          <p className="flex items-start gap-1.5 text-[11px] leading-snug text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden="true" />
            <span>
              No raw microphone audio is recorded, uploaded or stored by MediBridge. Speech
              recognition and spoken voices are provided by your browser; recognition may use your
              browser vendor&apos;s speech service.
            </span>
          </p>
          {!active && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 shrink-0 px-2.5 text-xs text-navy-700"
              onClick={() => onUseTextChat()}
            >
              Use text chat
            </Button>
          )}
        </div>

        <details className="text-[11px] text-muted-foreground">
          <summary className="cursor-pointer font-medium hover:text-navy-800">
            Languages, privacy &amp; browser limitations
          </summary>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 leading-snug">
            {capabilities.limitations.map((limitation) => (
              <li key={limitation}>{limitation}</li>
            ))}
            <li>
              Speech recognition is not a diagnosis or a substitute for emergency care. For
              severe or life-threatening symptoms, contact local emergency services.
            </li>
          </ul>
        </details>
      </div>
    </section>
  );
}
