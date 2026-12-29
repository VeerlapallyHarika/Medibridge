import { Globe2 } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { VOICE_LANGUAGES, getVoiceLanguage, type VoiceLanguageCode } from '@/services/voice/voiceTypes';
import type { VoiceCapabilities } from '@/services/voice/voiceCapabilities';

export interface VoiceLanguageSelectorProps {
  value: VoiceLanguageCode;
  onChange: (language: VoiceLanguageCode) => void;
  capabilities: VoiceCapabilities;
  disabled?: boolean;
  className?: string;
}

function voiceAvailabilityLabel(
  availability: VoiceCapabilities['languages'][VoiceLanguageCode]['synthesisVoice'],
): string {
  switch (availability) {
    case 'installed':
      return 'Installed voice available for spoken replies.';
    case 'language-match-only':
      return 'No exact regional voice is installed; the browser may use a related voice for spoken replies.';
    default:
      return 'No matching voice is installed; spoken replies may be unavailable or use the browser default voice.';
  }
}

/**
 * Manual language selector. MediBridge does not auto-detect spoken language or translate between
 * languages; the selected locale is used for recognition, spoken playback and the existing
 * assistant `locale` request field for the current turn.
 */
export function VoiceLanguageSelector({
  value,
  onChange,
  capabilities,
  disabled = false,
  className,
}: VoiceLanguageSelectorProps) {
  const selected = getVoiceLanguage(value);
  const capability = capabilities.languages[value];

  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      <div className="flex items-center gap-1.5">
        <Globe2 className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
        <Label htmlFor="voice-language-select" className="text-xs font-semibold text-navy-900">
          Voice language
        </Label>
      </div>
      <select
        id="voice-language-select"
        value={value}
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.value;
          if (next === 'en-IN' || next === 'hi-IN' || next === 'te-IN') {
            onChange(next);
          }
        }}
        aria-describedby="voice-language-help"
        className="h-9 w-full rounded-lg border border-input bg-white px-3 text-xs text-navy-900 shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-[220px]"
      >
        {VOICE_LANGUAGES.map((language) => (
          <option key={language.code} value={language.code}>
            {language.label} — {language.nativeLabel}
          </option>
        ))}
      </select>
      <p id="voice-language-help" className="max-w-xl text-[11px] leading-snug text-muted-foreground">
        Choose the language you will speak. Switching applies to the next turn; spoken language is
        not auto-detected and your words are not translated. {selected.limitation}{' '}
        {voiceAvailabilityLabel(capability.synthesisVoice)}
      </p>
    </div>
  );
}
