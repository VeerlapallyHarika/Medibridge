import { AlertTriangle, Check, Edit3, Info, Mic, RotateCcw, Send } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  formatConfidencePercent,
  getVoiceLanguage,
  isVoiceLanguageCode,
} from '@/services/voice/voiceTypes';
import type { VoiceSessionState } from '@/services/voice/voiceSessionMachine';

export interface VoiceTranscriptProps {
  state: VoiceSessionState;
  onEdit: (text: string) => void;
  onConfirm: () => void;
  onCancelReview: () => void;
  onStopListening: () => void;
  onUseTextChat: (text?: string) => void;
}

function languageBadgeLabel(state: VoiceSessionState): string | null {
  const code = state.turnLanguage ?? state.language;
  if (!isVoiceLanguageCode(code)) return null;
  const language = getVoiceLanguage(code);
  return `${language.nativeLabel} (${code})`;
}

/**
 * Displays live (non-final) speech separately from the editable final transcript. Partial results
 * are clearly marked as not sent and are never submitted. The final transcript is shown verbatim
 * so the patient can check medical terms, numbers and dosages before sending.
 */
export function VoiceTranscript({
  state,
  onEdit,
  onConfirm,
  onCancelReview,
  onStopListening,
  onUseTextChat,
}: VoiceTranscriptProps) {
  if (!state.sessionActive) return null;

  const spoken = state.transcript.trim();
  const interim = state.interimTranscript.trim();
  const languageLabel = languageBadgeLabel(state);
  const confidencePercent = formatConfidencePercent(state.confidence);

  if (state.status === 'LISTENING') {
    return (
      <div
        className="rounded-xl border border-border bg-white p-3"
        data-testid="voice-live-transcript"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Live transcript — not sent yet
          </p>
          {languageLabel && (
            <Badge variant="outline" className="text-[10px]">
              {languageLabel}
            </Badge>
          )}
        </div>
        {spoken || interim ? (
          <p
            className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-navy-900"
            aria-live="polite"
          >
            {spoken && <span>{spoken} </span>}
            {interim && <span className="italic text-muted-foreground">{interim}</span>}
          </p>
        ) : (
          <p className="mt-1.5 text-xs text-muted-foreground" aria-live="polite">
            Speak now. Your words appear here for review before sending.
          </p>
        )}
        <p className="mt-2 text-[11px] text-muted-foreground">
          Partial or unfinished speech is never sent automatically.
        </p>
      </div>
    );
  }

  if (state.status === 'PROCESSING_SPEECH') {
    return (
      <div
        className="rounded-xl border border-teal-200 bg-teal-50/60 p-3"
        data-testid="voice-hands-free-countdown"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-800">
            Final transcript received
          </p>
          {languageLabel && (
            <Badge variant="outline" className="border-teal-200 bg-white text-[10px] text-teal-800">
              {languageLabel}
            </Badge>
          )}
        </div>
        <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-navy-900">
          {state.transcript}
        </p>
        <p className="mt-2 text-[11px] text-teal-900">
          Hands-free mode will send this after {(state.handsFreeSilenceMs / 1000).toFixed(1)}s of
          silence. Keep speaking to add more, or review it now.
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-2 h-8 gap-1.5 bg-white text-xs"
          onClick={onStopListening}
        >
          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
          Review before sending
        </Button>
      </div>
    );
  }

  if (state.status === 'TRANSCRIPT_REVIEW') {
    return (
      <div
        className="rounded-xl border border-amber-200 bg-white p-3 shadow-sm"
        data-testid="voice-transcript-review"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label
            htmlFor="voice-transcript-input"
            className="text-xs font-semibold text-navy-900"
          >
            Review your transcript before sending
          </Label>
          <div className="flex flex-wrap items-center gap-1.5">
            {languageLabel && (
              <Badge variant="outline" className="text-[10px]">
                {languageLabel}
              </Badge>
            )}
            {state.lowConfidence ? (
              <Badge variant="warning" className="text-[10px]">
                Low confidence
              </Badge>
            ) : state.confidenceAvailable && confidencePercent ? (
              <Badge variant="secondary" className="text-[10px]">
                Confidence {confidencePercent}
              </Badge>
            ) : (
              <Badge variant="muted" className="text-[10px]">
                Confidence score unavailable
              </Badge>
            )}
            {state.transcriptEdited && (
              <Badge variant="success" className="gap-1 text-[10px]">
                <Check className="h-2.5 w-2.5" aria-hidden="true" />
                Edited by you
              </Badge>
            )}
          </div>
        </div>

        <Textarea
          id="voice-transcript-input"
          value={state.transcript}
          onChange={(event) => onEdit(event.target.value)}
          rows={3}
          maxLength={20000}
          aria-label="Review transcript before sending"
          placeholder="Your spoken words will appear here for review."
          className="mt-2 min-h-[76px] text-sm"
        />

        {state.lowConfidence && (
          <div
            role="alert"
            data-testid="voice-low-confidence-warning"
            className="mt-2 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] leading-snug text-amber-900"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Low-confidence transcript. Please check medical terms, medicine names, numbers,
              dosages and units carefully before sending — or choose Speak again.
            </span>
          </div>
        )}
        {!state.lowConfidence && !state.confidenceAvailable && (
          <div
            className="mt-2 flex items-start gap-2 rounded-lg border border-border bg-slate-50 px-2.5 py-2 text-[11px] leading-snug text-navy-700"
            data-testid="voice-confidence-unavailable"
          >
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden="true" />
            <span>
              This browser did not report a confidence score. Please review the transcript
              carefully, especially medical terms and numbers.
            </span>
          </div>
        )}

        <p className="mt-2 text-[11px] leading-snug text-muted-foreground">
          MediBridge will send exactly the text shown above. Nothing is translated or
          auto-corrected, so verify medicine names, allergies, numbers, dosages and units.
        </p>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-8 gap-1.5 text-xs"
            onClick={onConfirm}
            disabled={state.transcript.trim().length === 0}
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            Send message
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 gap-1.5 text-xs"
            onClick={onCancelReview}
          >
            <Mic className="h-3.5 w-3.5" aria-hidden="true" />
            Speak again
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 px-2.5 text-xs text-muted-foreground"
            onClick={() => onUseTextChat(state.transcript)}
          >
            Edit in text chat
          </Button>
        </div>
      </div>
    );
  }

  if (
    state.status === 'ERROR' &&
    state.error?.code === 'submit-failed' &&
    spoken.length > 0
  ) {
    return (
      <div
        className="rounded-xl border border-red-200 bg-red-50/50 p-3"
        data-testid="voice-submit-failed"
      >
        <p className="text-xs font-semibold text-red-800">
          Your message was not sent. The transcript is preserved below.
        </p>
        {state.error.message && (
          <p className="mt-0.5 text-[11px] leading-snug text-red-800">{state.error.message}</p>
        )}
        <p className="mt-1.5 whitespace-pre-wrap rounded-lg border border-border bg-white px-2.5 py-2 text-sm leading-relaxed text-navy-900">
          {state.transcript}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-8 gap-1.5 text-xs"
            onClick={onConfirm}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Try sending again
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={cn('h-8 bg-white text-xs')}
            onClick={() => onUseTextChat(state.transcript)}
          >
            Edit in text chat
          </Button>
        </div>
      </div>
    );
  }

  return null;
}
