import { getSpeechRecognitionConstructor } from './speechRecognitionService';
import { selectBestVoice } from './speechSynthesisService';
import {
  VOICE_LANGUAGES,
  type SpeechSynthesisVoiceInfo,
  type VoiceLanguageCode,
} from './voiceTypes';

export type SynthesisVoiceAvailability = 'installed' | 'language-match-only' | 'missing';

export interface VoiceLanguageCapability {
  code: VoiceLanguageCode;
  label: string;
  nativeLabel: string;
  recognition: 'browser-dependent' | 'unavailable';
  synthesisVoice: SynthesisVoiceAvailability;
  synthesisVoiceName: string | null;
}

export interface VoiceCapabilities {
  recognitionSupported: boolean;
  synthesisSupported: boolean;
  microphonePermissionApiSupported: boolean;
  bargeInDetectionSupported: boolean;
  automaticLanguageDetectionSupported: false;
  recognitionProvider: 'browser-web-speech' | 'none';
  synthesisProvider: 'browser-speech-synthesis' | 'none';
  languages: Record<VoiceLanguageCode, VoiceLanguageCapability>;
  limitations: string[];
}

export interface VoiceCapabilityOverrides {
  recognitionSupported?: boolean;
  synthesisSupported?: boolean;
  microphonePermissionApiSupported?: boolean;
  bargeInDetectionSupported?: boolean;
}

interface AudioContextWindow extends Window {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

function detectRecognitionSupport(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

function detectSynthesisSupport(): boolean {
  if (typeof window === 'undefined') return false;
  const synthesisWindow = window as AudioContextWindow & {
    speechSynthesis?: SpeechSynthesis;
    SpeechSynthesisUtterance?: unknown;
  };
  return Boolean(synthesisWindow.speechSynthesis && synthesisWindow.SpeechSynthesisUtterance);
}

function detectMicrophonePermissionSupport(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  );
}

function detectAudioContextSupport(): boolean {
  if (typeof window === 'undefined') return false;
  const audioWindow = window as AudioContextWindow;
  return Boolean(audioWindow.AudioContext || audioWindow.webkitAudioContext);
}

export function detectVoiceCapabilities(
  voices: readonly SpeechSynthesisVoiceInfo[] = [],
  overrides: VoiceCapabilityOverrides = {},
): VoiceCapabilities {
  const recognitionSupported = overrides.recognitionSupported ?? detectRecognitionSupport();
  const synthesisSupported = overrides.synthesisSupported ?? detectSynthesisSupport();
  const microphonePermissionApiSupported =
    overrides.microphonePermissionApiSupported ?? detectMicrophonePermissionSupport();
  const bargeInDetectionSupported =
    overrides.bargeInDetectionSupported ??
    (microphonePermissionApiSupported && detectAudioContextSupport());

  const languages = {} as Record<VoiceLanguageCode, VoiceLanguageCapability>;
  for (const language of VOICE_LANGUAGES) {
    const code = language.code as VoiceLanguageCode;
    const selection = selectBestVoice(voices, code);
    const synthesisVoice: SynthesisVoiceAvailability =
      selection.match === 'exact'
        ? 'installed'
        : selection.match === 'language'
          ? 'language-match-only'
          : 'missing';
    languages[code] = {
      code,
      label: language.label,
      nativeLabel: language.nativeLabel,
      recognition: recognitionSupported ? 'browser-dependent' : 'unavailable',
      synthesisVoice,
      synthesisVoiceName: selection.voice?.name ?? null,
    };
  }

  const limitations: string[] = [
    'Automatic language detection is not provided by the browser Web Speech API. Choose a language manually and switch languages between turns.',
    'Recognition accuracy, language support and availability vary by browser, operating system and network. Browser speech recognition may use your browser vendor online speech service.',
    'English medical terms spoken inside Hindi or Telugu sentences may be transliterated by the speech engine. MediBridge never auto-corrects or translates medication names, allergies, dosages or medical values — review the transcript before sending.',
    'Spoken playback uses voices installed in your browser and operating system. If a matching voice is missing, the browser fallback voice may be used or speech may be unavailable.',
    'MediBridge does not record or store raw microphone audio. Speech recognition itself is performed by the browser speech engine.',
  ];
  if (!recognitionSupported) {
    limitations.unshift(
      'Speech recognition is not supported in this browser. Voice mode is unavailable; text chat works normally.',
    );
  }
  if (!synthesisSupported) {
    limitations.push('Spoken responses are not supported in this browser. Responses remain available as text.');
  }

  return {
    recognitionSupported,
    synthesisSupported,
    microphonePermissionApiSupported,
    bargeInDetectionSupported,
    automaticLanguageDetectionSupported: false,
    recognitionProvider: recognitionSupported ? 'browser-web-speech' : 'none',
    synthesisProvider: synthesisSupported ? 'browser-speech-synthesis' : 'none',
    languages,
    limitations,
  };
}
