import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantResponse } from '@/types/ai';
import type { BargeInDetector, BargeInDetectorOptions } from '@/services/voice/voiceActivityDetector';
import type { VoicePreferences } from '@/services/voice/voiceSessionMachine';
import {
  createVoiceError,
  type SpeechRecognitionHandlers,
  type SpeechRecognitionProvider,
  type SpeechRecognitionStartOptions,
  type SpeechSynthesisHandlers,
  type SpeechSynthesisProvider,
  type SpeechSynthesisSpeakOptions,
  type SpeechSynthesisVoiceInfo,
  type VoiceError,
} from '@/services/voice/voiceTypes';
import {
  useVoiceConversation,
  type UseVoiceConversationOptions,
  type VoiceSubmissionOutcome,
} from '../useVoiceConversation';

class FakeRecognitionProvider implements SpeechRecognitionProvider {
  readonly kind = 'fake-recognition';
  supported = true;
  active = false;
  starts: SpeechRecognitionStartOptions[] = [];
  start = vi.fn(async (options: SpeechRecognitionStartOptions): Promise<void> => {
    this.starts.push(options);
    this.active = true;
    options.handlers.onStart?.();
  });
  stop = vi.fn(() => {
    this.active = false;
  });
  abort = vi.fn(() => {
    this.active = false;
  });
  setLanguage = vi.fn();
  isSupported = vi.fn(() => this.supported);
  isActive = vi.fn(() => this.active);

  currentOptions(): SpeechRecognitionStartOptions {
    const options = this.starts[this.starts.length - 1];
    if (!options) throw new Error('Recognition has not been started');
    return options;
  }

  handlers(): SpeechRecognitionHandlers {
    return this.currentOptions().handlers;
  }

  emitInterim(text: string) {
    this.handlers().onInterim?.(text);
  }

  emitFinal(text: string, confidence?: number) {
    this.handlers().onFinal?.(text, confidence);
  }

  emitError(error: VoiceError) {
    this.handlers().onError?.(error);
  }
}

class FakeSynthesisProvider implements SpeechSynthesisProvider {
  readonly kind = 'fake-synthesis';
  supported = true;
  active = false;
  paused = false;
  voices: SpeechSynthesisVoiceInfo[] = [
    { name: 'Fake English India', lang: 'en-IN', default: true, localService: true },
  ];
  spoken: Array<{ text: string; options: SpeechSynthesisSpeakOptions }> = [];
  speak = vi.fn((text: string, options: SpeechSynthesisSpeakOptions) => {
    this.spoken.push({ text, options });
    this.active = true;
    this.paused = false;
    options.handlers.onStart?.();
  });
  pause = vi.fn(() => {
    this.paused = true;
    this.spoken[this.spoken.length - 1]?.options.handlers.onPause?.();
  });
  resume = vi.fn(() => {
    this.paused = false;
    this.spoken[this.spoken.length - 1]?.options.handlers.onResume?.();
  });
  stop = vi.fn(() => {
    this.active = false;
    this.paused = false;
  });
  isSupported = vi.fn(() => this.supported);
  isSpeaking = vi.fn(() => this.active);
  isPaused = vi.fn(() => this.paused);
  getVoices = vi.fn(() => this.voices);
  onVoicesChanged = vi.fn((_listener: () => void) => () => undefined);
  dispose = vi.fn();

  currentHandlers(): SpeechSynthesisHandlers {
    const last = this.spoken[this.spoken.length - 1];
    if (!last) throw new Error('No utterance was spoken');
    return last.options.handlers;
  }

  emitEnd() {
    this.active = false;
    this.currentHandlers().onEnd?.();
  }

  emitError(error: VoiceError) {
    this.currentHandlers().onError?.(error);
  }
}

function makeResponse(overrides: Partial<AssistantResponse> = {}): AssistantResponse {
  return {
    conversationId: 'conv-1',
    runId: 'run-1',
    runStatus: 'COMPLETED',
    message: {
      id: 'msg-1',
      role: 'ASSISTANT',
      content: 'Stay hydrated and rest.',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    responseType: 'GENERAL_GUIDANCE',
    urgencyLevel: 'ROUTINE_CARE',
    emergencyAlertTriggered: false,
    aiConsentGranted: true,
    llmUsed: true,
    model: 'test-model',
    selectedAgents: [],
    executedAgents: [],
    routingReasons: [],
    summary: 'Stay hydrated and rest.',
    keyPoints: ['Drink water.'],
    limitations: [],
    nextSteps: ['See a clinician if symptoms worsen.'],
    questionsForDoctor: [],
    recommendedSpecialties: [],
    structuredOutput: {},
    disclaimer: 'Not a diagnosis.',
    retentionDays: 30,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushAsync(times = 4) {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

interface SetupOverrides {
  onSubmitMessage?: UseVoiceConversationOptions['onSubmitMessage'];
  onCancelActiveRun?: UseVoiceConversationOptions['onCancelActiveRun'];
  initialPreferences?: VoicePreferences;
  enabled?: boolean;
  bargeInEnabled?: boolean;
  bargeInSupported?: boolean;
  createBargeInDetector?: UseVoiceConversationOptions['createBargeInDetector'];
  recognitionSupported?: boolean;
  synthesisSupported?: boolean;
  requestPermission?: () => Promise<void>;
}

function setup(overrides: SetupOverrides = {}) {
  const recognition = new FakeRecognitionProvider();
  if (overrides.recognitionSupported === false) recognition.supported = false;
  const synthesis = new FakeSynthesisProvider();
  if (overrides.synthesisSupported === false) synthesis.supported = false;
  const onSubmitMessage =
    overrides.onSubmitMessage ??
    vi.fn(async (): Promise<VoiceSubmissionOutcome> => ({ ok: true, response: makeResponse() }));
  const onCancelActiveRun = overrides.onCancelActiveRun ?? vi.fn(async () => undefined);
  const requestPermission = overrides.requestPermission ?? vi.fn(async () => undefined);

  const view = renderHook(() =>
    useVoiceConversation({
      onSubmitMessage,
      onCancelActiveRun,
      recognitionProvider: recognition,
      synthesisProvider: synthesis,
      requestMicrophonePermission: requestPermission,
      initialPreferences: overrides.initialPreferences,
      enabled: overrides.enabled,
      bargeInEnabled: overrides.bargeInEnabled ?? false,
      bargeInSupported: overrides.bargeInSupported,
      createBargeInDetector: overrides.createBargeInDetector,
    }),
  );

  return { view, recognition, synthesis, onSubmitMessage, onCancelActiveRun, requestPermission };
}

async function startVoice(ctx: ReturnType<typeof setup>) {
  await act(async () => {
    await ctx.view.result.current.startSession();
  });
  await flushAsync();
}

async function speakResponse(ctx: ReturnType<typeof setup>) {
  act(() => {
    ctx.recognition.emitFinal('I have a headache', 0.92);
  });
  act(() => {
    ctx.view.result.current.confirmTranscript();
  });
  await flushAsync(6);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useVoiceConversation', () => {
  it('requests microphone permission only after the patient starts voice mode', async () => {
    let grant!: () => void;
    const requestPermission = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          grant = resolve;
        }),
    );
    const ctx = setup({ requestPermission });

    expect(ctx.requestPermission).not.toHaveBeenCalled();
    expect(ctx.recognition.start).not.toHaveBeenCalled();
    expect(ctx.view.result.current.state.status).toBe('IDLE');

    let pending!: Promise<void>;
    act(() => {
      pending = ctx.view.result.current.startSession();
    });

    expect(ctx.view.result.current.state.status).toBe('REQUESTING_MICROPHONE');
    expect(ctx.requestPermission).toHaveBeenCalledTimes(1);
    expect(ctx.recognition.start).not.toHaveBeenCalled();
    expect(ctx.view.result.current.isMicrophoneLive).toBe(false);

    await act(async () => {
      grant();
      await pending;
    });
    await flushAsync();

    expect(ctx.view.result.current.state.status).toBe('LISTENING');
    expect(ctx.view.result.current.isMicrophoneLive).toBe(true);
    expect(ctx.recognition.start).toHaveBeenCalledTimes(1);
    const options = ctx.recognition.currentOptions();
    expect(options.locale).toBe('en-IN');
    expect(options.continuous).toBe(true);
    expect(options.autoRestart).toBe(true);
  });

  it('does not start when the assistant feature is disabled', async () => {
    const ctx = setup({ enabled: false });
    await act(async () => {
      await ctx.view.result.current.startSession();
    });
    expect(ctx.requestPermission).not.toHaveBeenCalled();
    expect(ctx.recognition.start).not.toHaveBeenCalled();
    expect(ctx.view.result.current.state.status).toBe('IDLE');
  });

  it('keeps interim speech separate, requires manual review, sends edited text once and speaks only response fields', async () => {
    const submit = deferred<VoiceSubmissionOutcome>();
    const onSubmitMessage = vi.fn(() => submit.promise);
    const ctx = setup({ onSubmitMessage });
    await startVoice(ctx);

    act(() => {
      ctx.recognition.emitInterim('I have a headache');
    });
    expect(ctx.view.result.current.state.status).toBe('LISTENING');
    expect(ctx.view.result.current.state.interimTranscript).toBe('I have a headache');
    expect(ctx.view.result.current.state.transcript).toBe('');
    expect(onSubmitMessage).not.toHaveBeenCalled();

    act(() => {
      ctx.recognition.emitFinal('I have a headache', 0.92);
    });
    await flushAsync(1);

    expect(ctx.view.result.current.state.status).toBe('TRANSCRIPT_REVIEW');
    expect(ctx.view.result.current.state.transcript).toBe('I have a headache');
    expect(ctx.view.result.current.state.interimTranscript).toBe('');
    expect(ctx.view.result.current.state.confidenceAvailable).toBe(true);
    expect(ctx.view.result.current.state.lowConfidence).toBe(false);
    expect(ctx.recognition.abort).toHaveBeenCalled();
    expect(onSubmitMessage).not.toHaveBeenCalled();

    // Manual editing changes exactly what will be sent; nothing else submits it.
    act(() => {
      ctx.view.result.current.editTranscript('I have a headache and fever');
    });
    expect(ctx.view.result.current.state.transcript).toBe('I have a headache and fever');
    expect(ctx.view.result.current.state.transcriptEdited).toBe(true);
    expect(onSubmitMessage).not.toHaveBeenCalled();

    act(() => {
      ctx.view.result.current.confirmTranscript();
    });
    await flushAsync(2);
    expect(ctx.view.result.current.state.status).toBe('AGENT_EXECUTION');
    expect(onSubmitMessage).toHaveBeenCalledTimes(1);
    expect(onSubmitMessage).toHaveBeenCalledWith('I have a headache and fever', 'en-IN');

    // Repeated confirm clicks while the request is in flight are ignored.
    act(() => {
      ctx.view.result.current.confirmTranscript();
      ctx.view.result.current.confirmTranscript();
    });
    await flushAsync(1);
    expect(onSubmitMessage).toHaveBeenCalledTimes(1);

    const response = makeResponse({
      summary: 'Stay hydrated and rest.',
      keyPoints: ['Drink water.'],
      nextSteps: ['See a clinician if symptoms worsen.'],
      disclaimer: 'Not a diagnosis.',
      routingReasons: ['SECRET_ROUTING_REASON'],
      selectedAgents: ['SAFETY'],
      structuredOutput: { rawJson: 'SHOULD_NOT_BE_SPOKEN' },
      executedAgents: ['SAFETY', 'GENERAL_GUIDANCE'],
    });
    await act(async () => {
      submit.resolve({ ok: true, response });
    });
    await flushAsync(6);

    expect(ctx.view.result.current.state.status).toBe('SPEAKING');
    expect(ctx.view.result.current.state.lastAssistantText).toContain('Stay hydrated and rest.');
    expect(ctx.synthesis.speak).toHaveBeenCalledTimes(1);
    const spoken = ctx.synthesis.spoken[0];
    expect(spoken.options.locale).toBe('en-IN');
    expect(spoken.text).toContain('Stay hydrated and rest.');
    expect(spoken.text).toContain('Drink water.');
    expect(spoken.text).toContain('See a clinician if symptoms worsen.');
    expect(spoken.text).toContain('Not a diagnosis.');
    expect(spoken.text).not.toContain('SECRET_ROUTING_REASON');
    expect(spoken.text).not.toContain('SHOULD_NOT_BE_SPOKEN');
    expect(spoken.text).not.toContain('SAFETY');

    // Finishing speech resumes listening as the next turn, using the same conversation pipeline.
    act(() => {
      ctx.synthesis.emitEnd();
    });
    await flushAsync(3);
    expect(ctx.view.result.current.state.status).toBe('LISTENING');
    expect(ctx.recognition.start).toHaveBeenCalledTimes(2);
  });

  it('flags low-confidence text and never auto-submits it in hands-free mode', async () => {
    vi.useFakeTimers();
    const ctx = setup({ initialPreferences: { handsFree: true, handsFreeSilenceMs: 1000 } });
    await startVoice(ctx);

    act(() => {
      ctx.recognition.emitFinal('Take 5 mg', 0.35);
    });
    expect(ctx.view.result.current.state.status).toBe('TRANSCRIPT_REVIEW');
    expect(ctx.view.result.current.state.lowConfidence).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(ctx.onSubmitMessage).not.toHaveBeenCalled();
    expect(ctx.view.result.current.state.status).toBe('TRANSCRIPT_REVIEW');

    act(() => {
      ctx.view.result.current.editTranscript('Take 50 mg');
    });
    act(() => {
      ctx.view.result.current.confirmTranscript();
    });
    await flushAsync(5);
    expect(ctx.onSubmitMessage).toHaveBeenCalledTimes(1);
    expect(ctx.onSubmitMessage).toHaveBeenCalledWith('Take 50 mg', 'en-IN');
  });

  it('hands-free sends only a final transcript after silence and cancels the countdown on new speech', async () => {
    vi.useFakeTimers();
    const ctx = setup({ initialPreferences: { handsFree: true, handsFreeSilenceMs: 1200 } });
    await startVoice(ctx);

    act(() => {
      ctx.recognition.emitInterim('I have fever');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(ctx.onSubmitMessage).not.toHaveBeenCalled();

    act(() => {
      ctx.recognition.emitFinal('I have fever', 0.9);
    });
    expect(ctx.view.result.current.state.status).toBe('PROCESSING_SPEECH');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1199);
    });
    expect(ctx.onSubmitMessage).not.toHaveBeenCalled();

    // New interim speech cancels the pending countdown and returns to listening.
    act(() => {
      ctx.recognition.emitInterim('and cough');
    });
    expect(ctx.view.result.current.state.status).toBe('LISTENING');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(ctx.onSubmitMessage).not.toHaveBeenCalled();

    act(() => {
      ctx.recognition.emitFinal('and cough', 0.9);
    });
    expect(ctx.view.result.current.state.status).toBe('PROCESSING_SPEECH');
    expect(ctx.view.result.current.state.transcript).toBe('I have fever and cough');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1199);
    });
    expect(ctx.onSubmitMessage).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await flushAsync(5);
    expect(ctx.onSubmitMessage).toHaveBeenCalledTimes(1);
    expect(ctx.onSubmitMessage).toHaveBeenCalledWith('I have fever and cough', 'en-IN');
  });

  it('turning hands-free off during the countdown holds the transcript for manual review', async () => {
    vi.useFakeTimers();
    const ctx = setup({ initialPreferences: { handsFree: true, handsFreeSilenceMs: 1000 } });
    await startVoice(ctx);

    act(() => {
      ctx.recognition.emitFinal('I have a rash', 0.9);
    });
    expect(ctx.view.result.current.state.status).toBe('PROCESSING_SPEECH');

    act(() => {
      ctx.view.result.current.setHandsFree(false);
    });
    await flushAsync(2);
    expect(ctx.view.result.current.state.status).toBe('TRANSCRIPT_REVIEW');
    expect(ctx.view.result.current.state.transcript).toBe('I have a rash');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(ctx.onSubmitMessage).not.toHaveBeenCalled();
  });

  it('switches recognition language per turn, restarts listening and passes the locale to the existing submit pipeline', async () => {
    const ctx = setup();
    await startVoice(ctx);
    expect(ctx.recognition.start).toHaveBeenCalledTimes(1);

    act(() => {
      ctx.view.result.current.setLanguage('te-IN');
    });
    await flushAsync(4);

    expect(ctx.view.result.current.state.language).toBe('te-IN');
    expect(ctx.view.result.current.state.status).toBe('LISTENING');
    expect(ctx.recognition.abort).toHaveBeenCalled();
    expect(ctx.recognition.start).toHaveBeenCalledTimes(2);
    expect(ctx.recognition.currentOptions().locale).toBe('te-IN');

    act(() => {
      ctx.recognition.emitFinal('నాకు జ్వరం ఉంది', 0.9);
    });
    expect(ctx.view.result.current.state.turnLanguage).toBe('te-IN');
    act(() => {
      ctx.view.result.current.confirmTranscript();
    });
    await flushAsync(6);

    expect(ctx.onSubmitMessage).toHaveBeenCalledTimes(1);
    expect(ctx.onSubmitMessage).toHaveBeenCalledWith('నాకు జ్వరం ఉంది', 'te-IN');
    expect(ctx.view.result.current.state.language).toBe('te-IN');
  });

  it('supports TTS pause/resume/stop, replay and explicit interrupt-and-listen without losing the response', async () => {
    const ctx = setup();
    await startVoice(ctx);
    await speakResponse(ctx);

    expect(ctx.view.result.current.state.status).toBe('SPEAKING');
    expect(ctx.synthesis.spoken).toHaveLength(1);

    act(() => {
      ctx.view.result.current.pauseSpeech();
    });
    expect(ctx.synthesis.pause).toHaveBeenCalledTimes(1);
    expect(ctx.view.result.current.state.status).toBe('SPEAKING');
    expect(ctx.view.result.current.state.speechPaused).toBe(true);

    act(() => {
      ctx.view.result.current.resumeSpeech();
    });
    expect(ctx.synthesis.resume).toHaveBeenCalledTimes(1);
    expect(ctx.view.result.current.state.speechPaused).toBe(false);

    act(() => {
      ctx.view.result.current.stopSpeaking();
    });
    expect(ctx.view.result.current.state.status).toBe('INTERRUPTED');
    expect(ctx.view.result.current.state.lastAssistantText).not.toBeNull();
    const originalSpeech = ctx.view.result.current.state.lastAssistantText;
    expect(ctx.synthesis.stop).toHaveBeenCalled();

    act(() => {
      ctx.view.result.current.replaySpeech();
    });
    await flushAsync(4);
    expect(ctx.view.result.current.state.status).toBe('SPEAKING');
    expect(ctx.synthesis.spoken).toHaveLength(2);
    expect(ctx.synthesis.spoken[1].text).toBe(originalSpeech);

    act(() => {
      ctx.view.result.current.interruptAndListen();
    });
    await flushAsync(4);
    expect(ctx.view.result.current.state.status).toBe('LISTENING');
    expect(ctx.view.result.current.state.lastAssistantText).toBe(originalSpeech);
    expect(ctx.recognition.start).toHaveBeenCalledTimes(2);
  });

  it('stops playback immediately on spoken barge-in and resumes listening; detector failures are harmless', async () => {
    let triggerSpeech: (() => void) | null = null;
    const stopDetector = vi.fn();
    const startDetector = vi.fn(async () => undefined);
    const createDetector = vi.fn((options: BargeInDetectorOptions): BargeInDetector => {
      triggerSpeech = options.onSpeechStart;
      return {
        start: startDetector,
        stop: stopDetector,
        isActive: vi.fn(() => true),
      };
    });
    const ctx = setup({
      bargeInEnabled: true,
      bargeInSupported: true,
      createBargeInDetector: createDetector,
    });
    await startVoice(ctx);
    await speakResponse(ctx);

    expect(createDetector).toHaveBeenCalledTimes(1);
    expect(startDetector).toHaveBeenCalledTimes(1);
    expect(ctx.view.result.current.state.status).toBe('SPEAKING');

    act(() => {
      triggerSpeech?.();
    });
    await flushAsync(4);
    expect(ctx.synthesis.stop).toHaveBeenCalled();
    expect(ctx.view.result.current.state.status).toBe('LISTENING');
    expect(ctx.view.result.current.state.lastAssistantText).not.toBeNull();
    expect(ctx.recognition.start).toHaveBeenCalledTimes(2);

    // A detector that cannot access the microphone must not break TTS controls.
    const failing = setup({
      bargeInEnabled: true,
      bargeInSupported: true,
      createBargeInDetector: () => ({
        start: vi.fn(async () => {
          throw new Error('microphone busy');
        }),
        stop: vi.fn(),
        isActive: vi.fn(() => true),
      }),
    });
    await startVoice(failing);
    await speakResponse(failing);
    expect(failing.view.result.current.state.status).toBe('SPEAKING');
    expect(failing.synthesis.speak).toHaveBeenCalledTimes(1);
  });

  it('handles denied microphone permission, retries permission and reports unsupported browsers without prompting', async () => {
    const requestPermission = vi.fn<() => Promise<void>>(async () => {
      throw createVoiceError('permission-denied');
    });
    const ctx = setup({ requestPermission });
    await startVoice(ctx);

    expect(ctx.view.result.current.state.status).toBe('ERROR');
    expect(ctx.view.result.current.state.error?.code).toBe('permission-denied');
    expect(ctx.recognition.start).not.toHaveBeenCalled();
    expect(requestPermission).toHaveBeenCalledTimes(1);

    requestPermission.mockImplementation(async () => undefined);
    act(() => {
      ctx.view.result.current.retryListening();
    });
    await flushAsync(5);
    expect(requestPermission).toHaveBeenCalledTimes(2);
    expect(ctx.view.result.current.state.status).toBe('LISTENING');
    expect(ctx.recognition.start).toHaveBeenCalledTimes(1);

    const unsupportedPermission = vi.fn(async () => undefined);
    const unsupported = setup({
      recognitionSupported: false,
      requestPermission: unsupportedPermission,
    });
    await startVoice(unsupported);
    expect(unsupported.view.result.current.state.status).toBe('ERROR');
    expect(unsupported.view.result.current.state.error?.code).toBe('unsupported-recognition');
    expect(unsupportedPermission).not.toHaveBeenCalled();
    expect(unsupported.recognition.start).not.toHaveBeenCalled();
    expect(unsupported.view.result.current.capabilities.recognitionSupported).toBe(false);
  });

  it('maps recognition errors and ignores no-speech during a hands-free countdown', async () => {
    const ctx = setup();
    await startVoice(ctx);

    act(() => {
      ctx.recognition.emitError(createVoiceError('no-speech'));
    });
    expect(ctx.view.result.current.state.status).toBe('ERROR');
    expect(ctx.view.result.current.state.error?.code).toBe('no-speech');
    await flushAsync(2);

    act(() => {
      ctx.view.result.current.retryListening();
    });
    await flushAsync(4);
    expect(ctx.view.result.current.state.status).toBe('LISTENING');
    expect(ctx.recognition.start).toHaveBeenCalledTimes(2);

    act(() => {
      ctx.recognition.emitError(createVoiceError('network'));
    });
    expect(ctx.view.result.current.state.status).toBe('ERROR');
    expect(ctx.view.result.current.state.error?.code).toBe('network');

    vi.useFakeTimers();
    const handsFree = setup({ initialPreferences: { handsFree: true, handsFreeSilenceMs: 900 } });
    await startVoice(handsFree);
    act(() => {
      handsFree.recognition.emitFinal('I feel dizzy', 0.9);
    });
    expect(handsFree.view.result.current.state.status).toBe('PROCESSING_SPEECH');
    act(() => {
      handsFree.recognition.emitError(createVoiceError('no-speech'));
    });
    expect(handsFree.view.result.current.state.status).toBe('PROCESSING_SPEECH');
    expect(handsFree.view.result.current.state.error).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(900);
    });
    await flushAsync(5);
    expect(handsFree.onSubmitMessage).toHaveBeenCalledWith('I feel dizzy', 'en-IN');
  });

  it('preserves a completed hands-free transcript for review if the recognition service fails mid-countdown', async () => {
    vi.useFakeTimers();
    const ctx = setup({ initialPreferences: { handsFree: true, handsFreeSilenceMs: 1200 } });
    await startVoice(ctx);
    act(() => {
      ctx.recognition.emitFinal('I have a rash', 0.9);
    });
    act(() => {
      ctx.recognition.emitError(createVoiceError('network'));
    });
    expect(ctx.view.result.current.state.status).toBe('TRANSCRIPT_REVIEW');
    expect(ctx.view.result.current.state.transcript).toBe('I have a rash');
    expect(ctx.view.result.current.state.notice).toContain('Review or edit');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(ctx.onSubmitMessage).not.toHaveBeenCalled();
  });

  it('preserves the transcript after submit failure, supports retry, and uses the existing cancel flow', async () => {
    const first = deferred<VoiceSubmissionOutcome>();
    const second = deferred<VoiceSubmissionOutcome>();
    let call = 0;
    const onSubmitMessage = vi.fn(() =>
      call++ === 0 ? first.promise : second.promise,
    );
    const ctx = setup({ onSubmitMessage });
    await startVoice(ctx);

    act(() => {
      ctx.recognition.emitFinal('Please check my report', 0.9);
    });
    act(() => {
      ctx.view.result.current.confirmTranscript();
    });
    await flushAsync(2);
    expect(ctx.view.result.current.state.status).toBe('AGENT_EXECUTION');
    expect(ctx.onSubmitMessage).toHaveBeenCalledTimes(1);

    await act(async () => {
      first.resolve({ ok: false, errorMessage: 'Service down' });
    });
    await flushAsync(3);
    expect(ctx.view.result.current.state.status).toBe('ERROR');
    expect(ctx.view.result.current.state.error?.code).toBe('submit-failed');
    expect(ctx.view.result.current.state.error?.message).toContain('Service down');
    expect(ctx.view.result.current.state.transcript).toBe('Please check my report');
    expect(ctx.synthesis.speak).not.toHaveBeenCalled();

    act(() => {
      ctx.view.result.current.confirmTranscript();
    });
    await flushAsync(2);
    expect(ctx.onSubmitMessage).toHaveBeenCalledTimes(2);
    expect(ctx.view.result.current.state.status).toBe('AGENT_EXECUTION');

    act(() => {
      void ctx.view.result.current.cancelActiveRun();
    });
    await flushAsync(2);
    expect(ctx.onCancelActiveRun).toHaveBeenCalledTimes(1);

    await act(async () => {
      second.resolve({ ok: false, aborted: true, errorMessage: 'Assistant run was cancelled.' });
    });
    await flushAsync(4);
    expect(ctx.view.result.current.state.status).toBe('LISTENING');
    expect(ctx.view.result.current.state.notice).toContain('cancelled');
    expect(ctx.synthesis.speak).not.toHaveBeenCalled();
  });

  it('ends the session cleanly while agents are running, cancels through the existing flow and ignores late responses', async () => {
    const submit = deferred<VoiceSubmissionOutcome>();
    const onSubmitMessage = vi.fn(() => submit.promise);
    const ctx = setup({ onSubmitMessage });
    await startVoice(ctx);
    act(() => {
      ctx.recognition.emitFinal('I need help', 0.9);
    });
    act(() => {
      ctx.view.result.current.confirmTranscript();
    });
    await flushAsync(2);
    expect(ctx.view.result.current.state.status).toBe('AGENT_EXECUTION');

    act(() => {
      ctx.view.result.current.endSession();
    });
    expect(ctx.view.result.current.state.status).toBe('IDLE');
    expect(ctx.view.result.current.state.sessionActive).toBe(false);
    expect(ctx.onCancelActiveRun).toHaveBeenCalledTimes(1);
    expect(ctx.recognition.abort).toHaveBeenCalled();
    expect(ctx.synthesis.stop).toHaveBeenCalled();

    await act(async () => {
      submit.resolve({ ok: true, response: makeResponse() });
    });
    await flushAsync(4);
    expect(ctx.view.result.current.state.status).toBe('IDLE');
    expect(ctx.synthesis.speak).not.toHaveBeenCalled();
  });

  it('aborts audio and cancels an in-flight request on unmount', async () => {
    const listening = setup();
    await startVoice(listening);
    expect(listening.view.result.current.state.status).toBe('LISTENING');
    listening.view.unmount();
    expect(listening.recognition.abort).toHaveBeenCalled();
    expect(listening.synthesis.stop).toHaveBeenCalled();

    const submit = deferred<VoiceSubmissionOutcome>();
    const cancelling = setup({ onSubmitMessage: vi.fn(() => submit.promise) });
    await startVoice(cancelling);
    act(() => {
      cancelling.recognition.emitFinal('Please help', 0.9);
    });
    act(() => {
      cancelling.view.result.current.confirmTranscript();
    });
    await flushAsync(2);
    expect(cancelling.view.result.current.state.status).toBe('AGENT_EXECUTION');
    cancelling.view.unmount();
    expect(cancelling.onCancelActiveRun).toHaveBeenCalledTimes(1);
    expect(cancelling.recognition.abort).toHaveBeenCalled();
    expect(cancelling.synthesis.stop).toHaveBeenCalled();
  });

  it('stops microphone/TTS and suspends voice when the tab becomes hidden, then requires explicit continue', async () => {
    const ctx = setup();
    await startVoice(ctx);

    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(ctx.view.result.current.state.status).toBe('INTERRUPTED');
      expect(ctx.view.result.current.state.notice).toContain('tab was hidden');
      expect(ctx.view.result.current.isMicrophoneLive).toBe(false);
      expect(ctx.recognition.abort).toHaveBeenCalled();

      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await flushAsync(2);
      expect(ctx.view.result.current.state.status).toBe('INTERRUPTED');
      expect(ctx.recognition.start).toHaveBeenCalledTimes(1);

      act(() => {
        ctx.view.result.current.resumeAfterInterrupt();
      });
      await flushAsync(3);
      expect(ctx.view.result.current.state.status).toBe('LISTENING');
      expect(ctx.recognition.start).toHaveBeenCalledTimes(2);
    } finally {
      delete (document as unknown as Record<string, unknown>).hidden;
    }
  });

  it('degrades honestly when TTS is unsupported or playback fails', async () => {
    const unsupported = setup({ synthesisSupported: false });
    await startVoice(unsupported);
    act(() => {
      unsupported.recognition.emitFinal('Hello', 0.9);
    });
    act(() => {
      unsupported.view.result.current.confirmTranscript();
    });
    await flushAsync(5);
    expect(unsupported.view.result.current.state.status).toBe('LISTENING');
    expect(unsupported.view.result.current.state.notice).toContain(
      'Spoken responses are not supported',
    );
    expect(unsupported.synthesis.speak).not.toHaveBeenCalled();

    const failing = setup();
    await startVoice(failing);
    await speakResponse(failing);
    expect(failing.view.result.current.state.status).toBe('SPEAKING');
    act(() => {
      failing.synthesis.emitError(
        createVoiceError('service-unavailable', 'Speaker playback failed.'),
      );
    });
    await flushAsync(2);
    expect(failing.view.result.current.state.status).toBe('LISTENING');
    expect(failing.view.result.current.state.notice).toBe('Speaker playback failed.');
    expect(failing.view.result.current.state.lastAssistantText).not.toBeNull();
  });
});
