import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { AssistantResponse } from '@/types/ai';
import {
  createBrowserSpeechRecognitionProvider,
  requestMicrophonePermission as defaultRequestMicrophonePermission,
} from '@/services/voice/speechRecognitionService';
import {
  buildSpeakableResponseText,
  createBrowserSpeechSynthesisProvider,
} from '@/services/voice/speechSynthesisService';
import { detectVoiceCapabilities, type VoiceCapabilities } from '@/services/voice/voiceCapabilities';
import {
  createInitialVoiceSessionState,
  voiceSessionReducer,
  type VoicePreferences,
  type VoiceSessionState,
  type VoiceSessionStatus,
} from '@/services/voice/voiceSessionMachine';
import {
  DEFAULT_SPECTRUM_BANDS,
  createAudioLevelMonitor,
  type AudioLevelMonitor,
  type AudioLevelMonitorOptions,
} from '@/services/voice/audioLevelMonitor';
import {
  createBargeInDetector,
  type BargeInDetector,
  type BargeInDetectorOptions,
} from '@/services/voice/voiceActivityDetector';
import {
  assessTranscriptConfidence,
  createVoiceError,
  isVoiceLanguageCode,
  type SpeechRecognitionHandlers,
  type SpeechRecognitionProvider,
  type SpeechSynthesisProvider,
  type SpeechSynthesisVoiceInfo,
  type VoiceError,
  type VoiceErrorCode,
  type VoiceLanguageCode,
} from '@/services/voice/voiceTypes';

export interface VoiceSubmissionOutcome {
  ok: boolean;
  aborted?: boolean;
  response?: AssistantResponse | null;
  /** Optional pre-built spoken text. When omitted the hook builds it from response fields. */
  speechText?: string | null;
  errorMessage?: string | null;
}

export interface UseVoiceConversationOptions {
  /**
   * Existing assistant submission pipeline. Voice messages must go through the same authenticated
   * conversation/message endpoint, AI consent handling and workflow as typed messages.
   */
  onSubmitMessage: (
    text: string,
    language: VoiceLanguageCode,
  ) => Promise<VoiceSubmissionOutcome>;
  /** Existing cancellation API/abort flow used when a voice request is interrupted or ended. */
  onCancelActiveRun?: () => Promise<void> | void;
  /** False when the assistant feature itself is disabled. */
  enabled?: boolean;
  initialPreferences?: VoicePreferences;
  recognitionProvider?: SpeechRecognitionProvider;
  synthesisProvider?: SpeechSynthesisProvider;
  /** Explicit permission request invoked only after the patient starts voice mode. */
  requestMicrophonePermission?: () => Promise<void>;
  /** Optional spoken barge-in while TTS is playing. Defaults to true when browser APIs exist. */
  bargeInEnabled?: boolean;
  /** Test/integration override for whether Web Audio barge-in detection is available. */
  bargeInSupported?: boolean;
  createBargeInDetector?: (options: BargeInDetectorOptions) => BargeInDetector;
  /** Optional real-time RMS audio level monitor factory (for listening orb animation). */
  createAudioLevelMonitor?: (options: AudioLevelMonitorOptions) => AudioLevelMonitor;
  /** Enable real-time mic RMS sampling while listening (used by full-screen Voice Mode). */
  audioLevelEnabled?: boolean;
  /**
   * When true, enables ChatGPT-style continuous voice mode:
   * - Silence `no-speech` timeouts quietly keep listening instead of showing an error screen.
   * - Final transcripts auto-send after a short silence pause without manual review stops.
   * - Speaking automatically resumes listening after completion.
   */
  continuousConversation?: boolean;
}

export interface UseVoiceConversationResult {
  state: VoiceSessionState;
  capabilities: VoiceCapabilities;
  isMicrophoneLive: boolean;
  isCancellingRun: boolean;
  /** Normalized real microphone RMS level (0–1) while actively listening & unmuted. */
  micLevel: number;
  /** Normalized real microphone voice-range frequency bands (0–1) for waveform bars. */
  micBands: number[];
  /** Increments on genuine TTS word/sentence boundary events while speaking. */
  speechPulse: number;
  /** Last assistant response when it triggered emergency escalation (from real backend data). */
  emergencyEscalation: { guidance: string | null; summary: string } | null;
  startSession: () => Promise<void>;
  endSession: () => void;
  stopListening: () => void;
  retryListening: () => void;
  editTranscript: (text: string) => void;
  confirmTranscript: () => void;
  cancelReview: () => void;
  setLanguage: (language: VoiceLanguageCode) => void;
  setHandsFree: (enabled: boolean) => void;
  setHandsFreeSilenceMs: (ms: number) => void;
  setMuted: (muted: boolean) => void;
  toggleMute: () => void;
  setSpeakResponses: (enabled: boolean) => void;
  pauseSpeech: () => void;
  resumeSpeech: () => void;
  stopSpeaking: () => void;
  replaySpeech: () => void;
  resumeAfterInterrupt: () => void;
  interruptAndListen: () => void;
  cancelActiveRun: () => Promise<void>;
  clearNotice: () => void;
}

const HIDDEN_TAB_MESSAGE =
  'Voice paused because this tab was hidden. Return and tap Continue listening.';

function isVoiceErrorShape(value: unknown): value is VoiceError {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<VoiceError>;
  return (
    typeof candidate.code === 'string' &&
    typeof candidate.message === 'string' &&
    typeof candidate.recoverable === 'boolean' &&
    typeof candidate.fallbackToText === 'boolean'
  );
}

function toVoiceError(error: unknown, fallbackCode: VoiceErrorCode = 'unknown'): VoiceError {
  if (isVoiceErrorShape(error)) return error;
  const name = (error as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return createVoiceError('permission-denied');
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return createVoiceError('microphone-unavailable');
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return createVoiceError('audio-capture');
  }
  return createVoiceError(fallbackCode);
}

function isListeningStatus(status: VoiceSessionStatus): boolean {
  return status === 'LISTENING' || status === 'PROCESSING_SPEECH';
}

/**
 * Owns the voice session lifecycle on top of the existing assistant pipeline:
 * microphone permission → browser speech recognition → manual review or hands-free silence
 * confirmation → existing `sendMessage`/workflow → optional TTS with interruption and replay.
 *
 * Raw audio is never retained, uploaded or persisted by this hook. Only the final transcript string
 * is passed to the existing assistant submission callback after patient confirmation (or explicit
 * hands-free mode). Partial/interim results are never submitted automatically.
 */
export function useVoiceConversation(
  options: UseVoiceConversationOptions,
): UseVoiceConversationResult {
  const [state, dispatch] = useReducer(
    voiceSessionReducer,
    {
      ...options.initialPreferences,
      ...(options.continuousConversation
        ? {
            handsFree: options.initialPreferences?.handsFree ?? true,
            handsFreeSilenceMs: options.initialPreferences?.handsFreeSilenceMs ?? 1200,
            requireReviewOnLowConfidence:
              options.initialPreferences?.requireReviewOnLowConfidence ?? false,
          }
        : {}),
    },
    createInitialVoiceSessionState,
  );
  const stateRef = useRef(state);
  stateRef.current = state;

  const [isCancellingRun, setIsCancellingRun] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micBands, setMicBands] = useState<number[]>(() => new Array<number>(DEFAULT_SPECTRUM_BANDS).fill(0));
  const [speechPulse, setSpeechPulse] = useState(0);
  const [emergencyEscalation, setEmergencyEscalation] = useState<{
    guidance: string | null;
    summary: string;
  } | null>(null);

  const recognitionRef = useRef<SpeechRecognitionProvider | null>(null);
  if (!recognitionRef.current) {
    recognitionRef.current = options.recognitionProvider ?? createBrowserSpeechRecognitionProvider();
  }
  const synthesisRef = useRef<SpeechSynthesisProvider | null>(null);
  if (!synthesisRef.current) {
    synthesisRef.current = options.synthesisProvider ?? createBrowserSpeechSynthesisProvider();
  }
  const recognition = recognitionRef.current;
  const synthesis = synthesisRef.current;

  // Latest callbacks/options are kept in refs so long-lived recognition/TTS handlers never call stale
  // closures from an earlier render.
  const onSubmitMessageRef = useRef(options.onSubmitMessage);
  const onCancelActiveRunRef = useRef(options.onCancelActiveRun);
  const requestPermissionRef = useRef(
    options.requestMicrophonePermission ?? defaultRequestMicrophonePermission,
  );
  const enabledRef = useRef(options.enabled !== false);
  const bargeInEnabledRef = useRef(options.bargeInEnabled !== false);
  const bargeInFactoryRef = useRef(options.createBargeInDetector ?? createBargeInDetector);
  const audioLevelFactoryRef = useRef(options.createAudioLevelMonitor ?? createAudioLevelMonitor);
  const audioLevelEnabledRef = useRef(Boolean(options.audioLevelEnabled));
  const continuousConversationRef = useRef(Boolean(options.continuousConversation));
  useEffect(() => {
    onSubmitMessageRef.current = options.onSubmitMessage;
    onCancelActiveRunRef.current = options.onCancelActiveRun;
    requestPermissionRef.current =
      options.requestMicrophonePermission ?? defaultRequestMicrophonePermission;
    enabledRef.current = options.enabled !== false;
    bargeInEnabledRef.current = options.bargeInEnabled !== false;
    bargeInFactoryRef.current = options.createBargeInDetector ?? createBargeInDetector;
    audioLevelFactoryRef.current = options.createAudioLevelMonitor ?? createAudioLevelMonitor;
    audioLevelEnabledRef.current = Boolean(options.audioLevelEnabled);
    continuousConversationRef.current = Boolean(options.continuousConversation);
  });

  const [voices, setVoices] = useState<SpeechSynthesisVoiceInfo[]>(() => {
    try {
      return synthesis.getVoices();
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const refreshVoices = () => {
      try {
        setVoices(synthesis.getVoices());
      } catch {
        setVoices([]);
      }
    };
    refreshVoices();
    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = synthesis.onVoicesChanged?.(refreshVoices);
    } catch {
      unsubscribe = undefined;
    }
    return () => {
      try {
        unsubscribe?.();
      } catch {
        // Ignore listener cleanup failures.
      }
    };
  }, [synthesis]);

  const capabilities = useMemo(
    () =>
      detectVoiceCapabilities(voices, {
        recognitionSupported: recognition.isSupported(),
        synthesisSupported: synthesis.isSupported(),
        ...(options.bargeInSupported !== undefined
          ? { bargeInDetectionSupported: options.bargeInSupported }
          : {}),
      }),
    [voices, recognition, synthesis, options.bargeInSupported],
  );
  const capabilitiesRef = useRef(capabilities);
  capabilitiesRef.current = capabilities;

  const sessionGenerationRef = useRef(0);
  const recognitionRunningRef = useRef(false);
  const activeRecognitionLanguageRef = useRef<VoiceLanguageCode | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechDuringCountdownRef = useRef(false);
  const submitInFlightRef = useRef(false);
  const cancelInFlightRef = useRef(false);
  const bargeInDetectorRef = useRef<BargeInDetector | null>(null);
  const audioLevelMonitorRef = useRef<AudioLevelMonitor | null>(null);

  const stopAudioLevelMonitor = useCallback(() => {
    const monitor = audioLevelMonitorRef.current;
    audioLevelMonitorRef.current = null;
    try {
      monitor?.stop();
    } catch {
      // Ignore monitor cleanup failures.
    }
    setMicLevel(0);
    setMicBands(new Array<number>(DEFAULT_SPECTRUM_BANDS).fill(0));
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopBargeIn = useCallback(() => {
    const detector = bargeInDetectorRef.current;
    bargeInDetectorRef.current = null;
    try {
      detector?.stop();
    } catch {
      // Ignore detector cleanup failures.
    }
  }, []);

  const stopRecognition = useCallback((abort = true) => {
    recognitionRunningRef.current = false;
    activeRecognitionLanguageRef.current = null;
    try {
      if (abort) recognitionRef.current?.abort();
      else recognitionRef.current?.stop();
    } catch {
      // Ignore stop/abort failures on already inactive recognizers.
    }
  }, []);

  const armSilenceTimer = useCallback(() => {
    clearSilenceTimer();
    const current = stateRef.current;
    if (!current.sessionActive || !current.handsFree) return;
    silenceTimerRef.current = setTimeout(() => {
      silenceTimerRef.current = null;
      const latest = stateRef.current;
      if (!latest.sessionActive || !latest.handsFree) return;
      if (latest.status !== 'PROCESSING_SPEECH') return;
      if (
        (latest.requireReviewOnLowConfidence && latest.lowConfidence) ||
        latest.transcript.trim().length === 0
      ) {
        return;
      }
      dispatch({ type: 'HANDS_FREE_SILENCE_CONFIRMED' });
    }, current.handsFreeSilenceMs);
  }, [clearSilenceTimer]);

  const beginRecognition = useCallback(
    (language: VoiceLanguageCode) => {
      const recognizer = recognitionRef.current;
      if (!recognizer) return;
      if (!recognizer.isSupported()) {
        dispatch({ type: 'RECOGNITION_ERROR', error: createVoiceError('unsupported-recognition') });
        return;
      }

      const generation = sessionGenerationRef.current;
      recognitionRunningRef.current = true;
      activeRecognitionLanguageRef.current = language;

      const handlers: SpeechRecognitionHandlers = {
        onStart: () => {
          if (generation !== sessionGenerationRef.current) return;
          if (!recognitionRunningRef.current) return;
          dispatch({ type: 'RECOGNITION_STARTED' });
        },
        onSpeechStart: () => {
          if (generation !== sessionGenerationRef.current) return;
          if (stateRef.current.status === 'PROCESSING_SPEECH') {
            clearSilenceTimer();
            speechDuringCountdownRef.current = true;
          }
        },
        onSpeechEnd: () => {
          if (generation !== sessionGenerationRef.current) return;
          if (
            stateRef.current.status === 'PROCESSING_SPEECH' &&
            stateRef.current.handsFree &&
            speechDuringCountdownRef.current
          ) {
            speechDuringCountdownRef.current = false;
            armSilenceTimer();
          }
        },
        onInterim: (text) => {
          if (generation !== sessionGenerationRef.current) return;
          clearSilenceTimer();
          speechDuringCountdownRef.current = false;
          const current = stateRef.current;
          if (!current.sessionActive || !isListeningStatus(current.status)) return;
          dispatch({ type: 'INTERIM_RESULT', text });
        },
        onFinal: (text, confidence) => {
          if (generation !== sessionGenerationRef.current) return;
          const current = stateRef.current;
          if (!current.sessionActive || !isListeningStatus(current.status)) return;
          const trimmed = text.trim();
          if (!trimmed) return;

          const assessment = assessTranscriptConfidence(confidence);
          // Manual panel review is enforced when requireReviewOnLowConfidence is true;
          // continuous Advanced Voice Mode auto-submits final utterances naturally after silence.
          const needsReview =
            !current.handsFree ||
            (current.requireReviewOnLowConfidence && assessment.lowConfidence);
          dispatch({
            type: 'FINAL_RESULT',
            text: trimmed,
            confidence: confidence ?? null,
            language: activeRecognitionLanguageRef.current ?? current.language,
            requiresReview: needsReview,
          });
          if (needsReview) {
            clearSilenceTimer();
          } else {
            speechDuringCountdownRef.current = false;
            armSilenceTimer();
          }
        },
        onEnd: () => {
          // The browser provider auto-restarts after an unexpected provider end while active.
          // Terminal stops are initiated by this hook and guarded by the state checks above.
        },
        onError: (error) => {
          if (generation !== sessionGenerationRef.current) return;
          const current = stateRef.current;
          if (!current.sessionActive) return;

          // In hands-free silence countdown, a browser "no-speech" timeout while waiting for the
          // patient to continue simply lets the countdown finish instead of failing the turn.
          if (
            error.code === 'no-speech' &&
            current.status === 'PROCESSING_SPEECH' &&
            current.handsFree
          ) {
            return;
          }
          // In continuous Advanced Voice Mode, natural quiet pauses trigger browser "no-speech"
          // events; let the provider auto-restart quietly instead of interrupting with an error.
          if (
            error.code === 'no-speech' &&
            continuousConversationRef.current &&
            current.handsFree &&
            current.status === 'LISTENING' &&
            !current.muted
          ) {
            return;
          }
          if (!isListeningStatus(current.status)) return;

          stopRecognition(true);
          clearSilenceTimer();
          dispatch({ type: 'RECOGNITION_ERROR', error });
        },
      };

      try {
        void Promise.resolve()
          .then(() => {
            if (generation !== sessionGenerationRef.current || !recognitionRunningRef.current) {
              return undefined;
            }
            return recognizer.start({
              locale: language,
              continuous: true,
              autoRestart: true,
              handlers,
            });
          })
          .catch((error: unknown) => {
            if (generation !== sessionGenerationRef.current) return;
            recognitionRunningRef.current = false;
            if (!stateRef.current.sessionActive) return;
            const voiceError = toVoiceError(error);
            dispatch({
              type: 'RECOGNITION_ERROR',
              error:
                voiceError.code === 'aborted'
                  ? createVoiceError('recognition-interrupted')
                  : voiceError,
            });
          });
      } catch (error) {
        recognitionRunningRef.current = false;
        dispatch({ type: 'RECOGNITION_ERROR', error: toVoiceError(error) });
      }
    },
    [armSilenceTimer, clearSilenceTimer, stopRecognition],
  );

  // Keeps the recognition provider aligned with the state machine. Recognition is active only in
  // LISTENING and hands-free PROCESSING_SPEECH when unmuted.
  useEffect(() => {
    const shouldListen = state.sessionActive && !state.muted && isListeningStatus(state.status);
    if (!shouldListen) {
      if (recognitionRunningRef.current) stopRecognition(true);
      stopAudioLevelMonitor();
      return;
    }
    if (
      recognitionRunningRef.current &&
      activeRecognitionLanguageRef.current === state.language
    ) {
      return;
    }
    if (recognitionRunningRef.current) stopRecognition(true);
    beginRecognition(state.language);
  }, [state.status, state.language, state.sessionActive, state.muted, beginRecognition, stopRecognition, stopAudioLevelMonitor]);

  // Real-time microphone RMS sampling for the Advanced Voice Mode orb. Strictly in memory.
  useEffect(() => {
    const shouldMonitor =
      audioLevelEnabledRef.current &&
      state.sessionActive &&
      !state.muted &&
      isListeningStatus(state.status);
    if (!shouldMonitor) {
      stopAudioLevelMonitor();
      return;
    }
    if (audioLevelMonitorRef.current) return;
    let cancelled = false;
    try {
      const monitor = audioLevelFactoryRef.current({
        onLevel: (level) => {
          if (!cancelled) setMicLevel(level);
        },
        onSpectrum: (bands) => {
          if (!cancelled) setMicBands(bands);
        },
      });
      audioLevelMonitorRef.current = monitor;
      void Promise.resolve()
        .then(() => {
          if (!cancelled && audioLevelMonitorRef.current === monitor) {
            return monitor.start();
          }
          return undefined;
        })
        .catch(() => {
          // Graceful fallback: orb remains calm without faking amplitude if audio analyser is unavailable.
          if (audioLevelMonitorRef.current === monitor) {
            audioLevelMonitorRef.current = null;
          }
          if (!cancelled) setMicLevel(0);
        });
    } catch {
      setMicLevel(0);
    }
    return () => {
      cancelled = true;
      stopAudioLevelMonitor();
    };
  }, [state.sessionActive, state.muted, state.status, stopAudioLevelMonitor]);

  // Clear any pending hands-free countdown whenever the state leaves PROCESSING_SPEECH or the
  // patient turns hands-free mode off.
  useEffect(() => {
    if (state.status !== 'PROCESSING_SPEECH' || !state.handsFree) {
      clearSilenceTimer();
      speechDuringCountdownRef.current = false;
    }
  }, [state.status, state.handsFree, clearSilenceTimer]);

  // If the configured silence duration changes while a countdown is running, restart the countdown
  // with the new duration (still only one pending submit can exist).
  useEffect(() => {
    if (
      state.status === 'PROCESSING_SPEECH' &&
      state.handsFree &&
      silenceTimerRef.current !== null
    ) {
      armSilenceTimer();
    }
    // Intentionally keyed on the configured duration; status transitions are handled elsewhere.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.handsFreeSilenceMs]);

  const performSubmit = useCallback(
    async (text: string, language: VoiceLanguageCode) => {
      if (submitInFlightRef.current) return;
      submitInFlightRef.current = true;
      const generation = sessionGenerationRef.current;
      clearSilenceTimer();
      stopBargeIn();
      stopAudioLevelMonitor();
      stopRecognition(true);
      dispatch({ type: 'AGENT_EXECUTION_STARTED' });

      let outcome: VoiceSubmissionOutcome;
      try {
        outcome = await onSubmitMessageRef.current(text, language);
      } catch {
        outcome = {
          ok: false,
          errorMessage: createVoiceError('submit-failed').message,
        };
      }
      submitInFlightRef.current = false;

      if (generation !== sessionGenerationRef.current) return;
      const current = stateRef.current;
      if (!current.sessionActive) return;

      if (outcome.ok) {
        const response = outcome.response ?? null;
        const isEmergency =
          response?.emergencyAlertTriggered === true ||
          response?.responseType === 'EMERGENCY_ESCALATION';
        if (isEmergency && response) {
          setEmergencyEscalation({
            guidance: response.emergencyGuidance ?? null,
            summary: response.summary || response.message?.content || '',
          });
        } else {
          setEmergencyEscalation(null);
        }
        const speechText = (
          outcome.speechText ?? (response ? buildSpeakableResponseText(response) : '')
        ).trim();
        const synthesisAvailable = Boolean(synthesisRef.current?.isSupported());
        const willSpeak = Boolean(current.speakResponses && speechText && synthesisAvailable);
        dispatch({
          type: 'ASSISTANT_RESPONSE_RECEIVED',
          speechText: speechText || null,
          willSpeak,
          runId: response?.runId ?? null,
        });
        if (current.speakResponses && speechText && !synthesisAvailable) {
          dispatch({
            type: 'SET_NOTICE',
            message: createVoiceError('unsupported-synthesis').message,
          });
        }
        return;
      }

      if (outcome.aborted) {
        dispatch({ type: 'TURN_CANCELLED', message: outcome.errorMessage ?? undefined });
        return;
      }

      dispatch({
        type: 'SUBMIT_FAILED',
        error: createVoiceError('submit-failed', outcome.errorMessage ?? undefined),
      });
    },
    [clearSilenceTimer, stopBargeIn, stopRecognition],
  );

  // Every path into SUBMITTING (manual confirm, hands-free silence confirmation, retry) funnels
  // through one guarded submission effect so duplicate messages cannot be sent.
  useEffect(() => {
    if (state.status !== 'SUBMITTING') return;
    const text = state.transcript.trim();
    if (!text) return;
    void performSubmit(text, state.turnLanguage ?? state.language);
  }, [state.status, state.transcript, state.turnLanguage, state.language, performSubmit]);

  const startBargeIn = useCallback((ignoreMutedState = false) => {
    if (!bargeInEnabledRef.current) return;
    if (!ignoreMutedState && stateRef.current.muted) return;
    if (!capabilitiesRef.current.bargeInDetectionSupported) return;
    if (bargeInDetectorRef.current) return;
    try {
      const detector = bargeInFactoryRef.current({
        onSpeechStart: () => {
          bargeInDetectorRef.current = null;
          if (stateRef.current.status !== 'SPEAKING') return;
          try {
            synthesisRef.current?.stop();
          } catch {
            // Ignore playback stop failures; state transition still stops speech UI.
          }
          dispatch({ type: 'INTERRUPT' });
          dispatch({ type: 'RESUME_AFTER_INTERRUPT' });
        },
      });
      bargeInDetectorRef.current = detector;
      void Promise.resolve()
        .then(() => detector.start())
        .catch(() => {
          if (bargeInDetectorRef.current === detector) {
            bargeInDetectorRef.current = null;
          }
        });
    } catch {
      // Barge-in is an enhancement; explicit mic/stop controls always remain available.
    }
  }, []);

  // Speak only the patient-facing response text of the current turn. Cleanup cancels playback when
  // leaving SPEAKING (interrupt, new response, session end, unmount).
  useEffect(() => {
    if (state.status !== 'SPEAKING') return;
    const synthesizer = synthesisRef.current;
    const current = stateRef.current;
    const text = current.lastAssistantText;
    if (!text) {
      dispatch({ type: 'SPEECH_ENDED' });
      return;
    }
    if (!synthesizer || !synthesizer.isSupported()) {
      dispatch({
        type: 'SPEECH_ERROR',
        message: createVoiceError('unsupported-synthesis').message,
      });
      return;
    }
    startBargeIn();
    try {
      synthesizer.speak(text, {
        locale: current.lastAssistantLanguage ?? current.language,
        handlers: {
          onStart: () => dispatch({ type: 'SPEECH_STARTED' }),
          onBoundary: () => setSpeechPulse((count) => count + 1),
          onEnd: () => dispatch({ type: 'SPEECH_ENDED' }),
          onPause: () => dispatch({ type: 'SPEECH_PAUSED' }),
          onResume: () => dispatch({ type: 'SPEECH_RESUMED' }),
          onError: (error) =>
            dispatch({
              type: 'SPEECH_ERROR',
              message:
                error?.message || createVoiceError('service-unavailable').message,
            }),
        },
      });
    } catch {
      dispatch({
        type: 'SPEECH_ERROR',
        message: createVoiceError(
          'service-unavailable',
          'Spoken playback failed or no suitable voice is installed. The response remains available as text.',
        ).message,
      });
    }
    return () => {
      stopBargeIn();
      try {
        synthesisRef.current?.stop();
      } catch {
        // Ignore cancellation failures on unload/interrupt.
      }
    };
  }, [state.status, startBargeIn, stopBargeIn]);

  const startSession = useCallback(async () => {
    const current = stateRef.current;
    if (current.sessionActive || !enabledRef.current) return;

    sessionGenerationRef.current += 1;
    const generation = sessionGenerationRef.current;
    setEmergencyEscalation(null);
    setSpeechPulse(0);
    dispatch({ type: 'START_SESSION_REQUESTED' });

    const recognizer = recognitionRef.current;
    if (!recognizer || !recognizer.isSupported()) {
      dispatch({
        type: 'RECOGNITION_ERROR',
        error: createVoiceError('unsupported-recognition'),
      });
      return;
    }

    try {
      await requestPermissionRef.current();
    } catch (error) {
      if (generation !== sessionGenerationRef.current) return;
      dispatch({ type: 'MICROPHONE_DENIED', error: toVoiceError(error) });
      return;
    }

    if (generation !== sessionGenerationRef.current) return;

    if (typeof document !== 'undefined' && document.hidden) {
      dispatch({ type: 'MICROPHONE_GRANTED' });
      dispatch({ type: 'SUSPEND_VOICE', message: HIDDEN_TAB_MESSAGE });
      return;
    }
    dispatch({ type: 'MICROPHONE_GRANTED' });
  }, []);

  const suspendForHiddenTab = useCallback(() => {
    const current = stateRef.current;
    if (!current.sessionActive) return;
    if (
      current.status !== 'LISTENING' &&
      current.status !== 'PROCESSING_SPEECH' &&
      current.status !== 'SPEAKING' &&
      current.status !== 'REQUESTING_MICROPHONE' &&
      current.status !== 'INTERRUPTED'
    ) {
      return;
    }
    clearSilenceTimer();
    stopBargeIn();
    stopAudioLevelMonitor();
    try {
      synthesisRef.current?.stop();
    } catch {
      // Ignore stop failures while tab is hidden.
    }
    stopRecognition(true);
    dispatch({ type: 'SUSPEND_VOICE', message: HIDDEN_TAB_MESSAGE });
  }, [clearSilenceTimer, stopBargeIn, stopAudioLevelMonitor, stopRecognition]);

  const endSession = useCallback(() => {
    const current = stateRef.current;
    if (!current.sessionActive && current.status === 'IDLE') return;
    sessionGenerationRef.current += 1;
    clearSilenceTimer();
    stopBargeIn();
    stopAudioLevelMonitor();
    setEmergencyEscalation(null);
    setSpeechPulse(0);
    try {
      synthesisRef.current?.stop();
    } catch {
      // Ignore playback stop failure during teardown.
    }
    stopRecognition(true);
    if (
      current.sessionActive &&
      (current.status === 'SUBMITTING' || current.status === 'AGENT_EXECUTION')
    ) {
      try {
        void onCancelActiveRunRef.current?.();
      } catch {
        // Cancellation is best-effort on teardown; local audio is already stopped.
      }
    }
    dispatch({ type: 'END_SESSION' });
  }, [clearSilenceTimer, stopBargeIn, stopAudioLevelMonitor, stopRecognition]);

  // Stop audio on hidden tabs and give the patient an explicit Continue action when they return.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibilityChange = () => {
      if (document.hidden) suspendForHiddenTab();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [suspendForHiddenTab]);

  // Unmount / page hide safety: stop recognition, TTS, barge-in and timers immediately.
  useEffect(() => {
    const teardown = (cancelRun: boolean) => {
      sessionGenerationRef.current += 1;
      if (silenceTimerRef.current !== null) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      const detector = bargeInDetectorRef.current;
      bargeInDetectorRef.current = null;
      try {
        detector?.stop();
      } catch {
        // Ignore cleanup failures.
      }
      const monitor = audioLevelMonitorRef.current;
      audioLevelMonitorRef.current = null;
      try {
        monitor?.stop();
      } catch {
        // Ignore cleanup failures.
      }
      try {
        synthesisRef.current?.stop();
      } catch {
        // Ignore cleanup failures.
      }
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore cleanup failures.
      }
      recognitionRunningRef.current = false;
      const current = stateRef.current;
      if (
        cancelRun &&
        current.sessionActive &&
        (current.status === 'SUBMITTING' || current.status === 'AGENT_EXECUTION')
      ) {
        try {
          void onCancelActiveRunRef.current?.();
        } catch {
          // Best-effort cancellation on page exit.
        }
      }
    };

    const handlePageHide = () => teardown(true);
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', handlePageHide);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', handlePageHide);
      }
      teardown(true);
    };
  }, []);

  const stopListening = useCallback(() => {
    const current = stateRef.current;
    if (!current.sessionActive || !isListeningStatus(current.status)) return;
    clearSilenceTimer();
    // Ask the provider to end gracefully, then move to review using the best captured text.
    stopRecognition(false);
    dispatch({ type: 'STOP_LISTENING' });
  }, [clearSilenceTimer, stopRecognition]);

  const retryListening = useCallback(() => {
    const current = stateRef.current;
    if (!current.sessionActive) return;
    clearSilenceTimer();
    stopBargeIn();
    try {
      synthesisRef.current?.stop();
    } catch {
      // Ignore playback stop failures.
    }
    const retryNeedsPermission =
      current.status === 'ERROR' &&
      (current.error?.code === 'permission-denied' ||
        current.error?.code === 'microphone-unavailable' ||
        current.error?.code === 'audio-capture');
    if (retryNeedsPermission) {
      const generation = sessionGenerationRef.current;
      void Promise.resolve()
        .then(() => requestPermissionRef.current())
        .then(() => {
          if (generation !== sessionGenerationRef.current) return;
          if (typeof document !== 'undefined' && document.hidden) {
            dispatch({ type: 'MICROPHONE_GRANTED' });
            dispatch({ type: 'SUSPEND_VOICE', message: HIDDEN_TAB_MESSAGE });
            return;
          }
          dispatch({ type: 'MICROPHONE_GRANTED' });
        })
        .catch((error: unknown) => {
          if (generation !== sessionGenerationRef.current) return;
          dispatch({ type: 'MICROPHONE_DENIED', error: toVoiceError(error) });
        });
      return;
    }
    dispatch({ type: 'RETRY_LISTENING' });
  }, [clearSilenceTimer, stopBargeIn]);

  const editTranscript = useCallback((text: string) => {
    dispatch({ type: 'EDIT_TRANSCRIPT', text });
  }, []);

  const confirmTranscript = useCallback(() => {
    if (submitInFlightRef.current) return;
    dispatch({ type: 'CONFIRM_TRANSCRIPT' });
  }, []);

  const cancelReview = useCallback(() => {
    const current = stateRef.current;
    if (
      current.status !== 'TRANSCRIPT_REVIEW' &&
      current.status !== 'PROCESSING_SPEECH'
    ) {
      return;
    }
    clearSilenceTimer();
    dispatch({ type: 'CANCEL_REVIEW' });
  }, [clearSilenceTimer]);

  const setLanguage = useCallback(
    (language: VoiceLanguageCode) => {
      if (!isVoiceLanguageCode(language)) return;
      const current = stateRef.current;
      if (current.language === language) return;
      if (isListeningStatus(current.status)) {
        clearSilenceTimer();
        // Restart recognition so the browser engine applies the new locale to the next utterance.
        stopRecognition(true);
      }
      dispatch({ type: 'SET_LANGUAGE', language });
    },
    [clearSilenceTimer, stopRecognition],
  );

  const setHandsFree = useCallback(
    (enabled: boolean) => {
      const current = stateRef.current;
      if (current.handsFree === enabled) return;
      if (!enabled) {
        clearSilenceTimer();
        if (current.status === 'PROCESSING_SPEECH') {
          stopRecognition(true);
        }
      }
      dispatch({ type: 'SET_HANDS_FREE', enabled });
    },
    [clearSilenceTimer, stopRecognition],
  );

  const setHandsFreeSilenceMs = useCallback((ms: number) => {
    dispatch({ type: 'SET_HANDS_FREE_SILENCE_MS', ms });
  }, []);

  const setMuted = useCallback(
    (muted: boolean) => {
      if (stateRef.current.muted === muted) return;
      if (muted) {
        clearSilenceTimer();
        stopBargeIn();
        stopAudioLevelMonitor();
        stopRecognition(true);
      }
      dispatch({ type: 'SET_MUTED', muted });
      if (!muted && stateRef.current.status === 'SPEAKING') {
        // Re-arm barge-in immediately after unmuting while speaking.
        startBargeIn(true);
      }
    },
    [clearSilenceTimer, stopBargeIn, stopAudioLevelMonitor, stopRecognition, startBargeIn],
  );

  const toggleMute = useCallback(() => {
    setMuted(!stateRef.current.muted);
  }, [setMuted]);

  const setSpeakResponses = useCallback(
    (enabled: boolean) => {
      if (!enabled && stateRef.current.status === 'SPEAKING') {
        try {
          synthesisRef.current?.stop();
        } catch {
          // Ignore stop failures; reducer also leaves SPEAKING.
        }
        stopBargeIn();
      }
      dispatch({ type: 'SET_SPEAK_RESPONSES', enabled });
    },
    [stopBargeIn],
  );

  const pauseSpeech = useCallback(() => {
    const current = stateRef.current;
    if (current.status !== 'SPEAKING' || current.speechPaused) return;
    try {
      synthesisRef.current?.pause();
    } catch {
      // Ignore unsupported pause; UI still reflects paused intent.
    }
    dispatch({ type: 'SPEECH_PAUSED' });
  }, []);

  const resumeSpeech = useCallback(() => {
    const current = stateRef.current;
    if (current.status !== 'SPEAKING' || !current.speechPaused) return;
    try {
      synthesisRef.current?.resume();
    } catch {
      // Ignore unsupported resume.
    }
    dispatch({ type: 'SPEECH_RESUMED' });
  }, []);

  const stopSpeaking = useCallback(() => {
    if (stateRef.current.status !== 'SPEAKING') return;
    try {
      synthesisRef.current?.stop();
    } catch {
      // Ignore stop failures; reducer still leaves SPEAKING.
    }
    stopBargeIn();
    dispatch({ type: 'INTERRUPT' });
  }, [stopBargeIn]);

  const replaySpeech = useCallback(() => {
    const current = stateRef.current;
    if (!current.sessionActive || !current.lastAssistantText) return;
    if (!synthesisRef.current?.isSupported()) {
      dispatch({
        type: 'SET_NOTICE',
        message: createVoiceError('unsupported-synthesis').message,
      });
      return;
    }
    dispatch({ type: 'SPEECH_REPLAY_REQUESTED' });
  }, []);

  const resumeAfterInterrupt = useCallback(() => {
    if (stateRef.current.status !== 'INTERRUPTED') return;
    dispatch({ type: 'RESUME_AFTER_INTERRUPT' });
  }, []);

  const interruptAndListen = useCallback(() => {
    const current = stateRef.current;
    if (!current.sessionActive) return;
    try {
      synthesisRef.current?.stop();
    } catch {
      // Ignore stop failures; reducer still leaves SPEAKING.
    }
    stopBargeIn();
    if (current.status === 'SPEAKING') {
      dispatch({ type: 'INTERRUPT' });
    }
    if (current.status === 'SPEAKING' || current.status === 'INTERRUPTED') {
      dispatch({ type: 'RESUME_AFTER_INTERRUPT' });
    }
  }, [stopBargeIn]);

  const cancelActiveRun = useCallback(async () => {
    const current = stateRef.current;
    if (current.status !== 'SUBMITTING' && current.status !== 'AGENT_EXECUTION') return;
    if (cancelInFlightRef.current) return;
    cancelInFlightRef.current = true;
    setIsCancellingRun(true);
    try {
      await onCancelActiveRunRef.current?.();
    } catch {
      // The page falls back to aborting its request; outcome handling updates the voice state.
    } finally {
      cancelInFlightRef.current = false;
      setIsCancellingRun(false);
    }
  }, []);

  const clearNotice = useCallback(() => {
    dispatch({ type: 'CLEAR_NOTICE' });
  }, []);

  return {
    state,
    capabilities,
    isMicrophoneLive: state.sessionActive && !state.muted && isListeningStatus(state.status),
    isCancellingRun,
    micLevel,
    micBands,
    speechPulse,
    emergencyEscalation,
    startSession,
    endSession,
    stopListening,
    retryListening,
    editTranscript,
    confirmTranscript,
    cancelReview,
    setLanguage,
    setHandsFree,
    setHandsFreeSilenceMs,
    setMuted,
    toggleMute,
    setSpeakResponses,
    pauseSpeech,
    resumeSpeech,
    stopSpeaking,
    replaySpeech,
    resumeAfterInterrupt,
    interruptAndListen,
    cancelActiveRun,
    clearNotice,
  };
}
