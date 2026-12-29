import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantMessage, AssistantResponse } from '@/types/ai';
import {
  useVoiceConversation,
  type UseVoiceConversationOptions,
  type VoiceSubmissionOutcome,
} from '@/hooks/useVoiceConversation';
import type {
  AudioLevelMonitor,
  AudioLevelMonitorOptions,
} from '@/services/voice/audioLevelMonitor';
import {
  createVoiceError,
  type SpeechRecognitionHandlers,
  type SpeechRecognitionProvider,
  type SpeechRecognitionStartOptions,
  type SpeechSynthesisProvider,
  type SpeechSynthesisSpeakOptions,
  type SpeechSynthesisVoiceInfo,
  type VoiceError,
} from '@/services/voice/voiceTypes';
import { AdvancedVoiceOverlay } from '../AdvancedVoiceOverlay';

class FakeRecognitionProvider implements SpeechRecognitionProvider {
  readonly kind = 'fake-recognition';
  supported = true;
  active = false;
  lastOptions: SpeechRecognitionStartOptions | null = null;
  start = vi.fn(async (options: SpeechRecognitionStartOptions) => {
    this.lastOptions = options;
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

  handlers(): SpeechRecognitionHandlers {
    if (!this.lastOptions) throw new Error('Recognition not started');
    return this.lastOptions.handlers;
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
  spoken: Array<{ text: string; options: SpeechSynthesisSpeakOptions }> = [];
  voices: SpeechSynthesisVoiceInfo[] = [
    { name: 'English India', lang: 'en-IN', default: true, localService: true },
    { name: 'Hindi India', lang: 'hi-IN', default: false, localService: true },
    { name: 'Telugu India', lang: 'te-IN', default: false, localService: true },
  ];
  speak = vi.fn((text: string, options: SpeechSynthesisSpeakOptions) => {
    this.spoken.push({ text, options });
    this.active = true;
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
  onVoicesChanged = vi.fn(() => () => undefined);
  dispose = vi.fn();

  finishCurrent() {
    this.active = false;
    this.spoken[this.spoken.length - 1]?.options.handlers.onEnd?.();
  }
}

class FakeAudioMonitor implements AudioLevelMonitor {
  active = false;
  onLevel: ((level: number) => void) | null = null;
  onSpectrum: ((bands: number[]) => void) | null = null;
  start = vi.fn(async () => {
    this.active = true;
  });
  stop = vi.fn(() => {
    this.active = false;
    this.onLevel?.(0);
    this.onSpectrum?.(new Array(9).fill(0));
  });
  isActive = vi.fn(() => this.active);

  emit(level: number, bands?: number[]) {
    this.onLevel?.(level);
    if (bands) this.onSpectrum?.(bands);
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
      content: 'Drink plenty of fluids and rest.',
      createdAt: '2026-12-29T00:00:00.000Z',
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
    summary: 'Drink plenty of fluids and rest.',
    keyPoints: [],
    limitations: [],
    nextSteps: [],
    questionsForDoctor: [],
    recommendedSpecialties: [],
    structuredOutput: {},
    disclaimer: 'Not a diagnosis.',
    retentionDays: 30,
    createdAt: '2026-12-29T00:00:00.000Z',
    ...overrides,
  };
}

interface HarnessProps {
  recognition: FakeRecognitionProvider;
  synthesis: FakeSynthesisProvider;
  monitor: FakeAudioMonitor;
  onSubmitMessage: UseVoiceConversationOptions['onSubmitMessage'];
  onCancelActiveRun?: UseVoiceConversationOptions['onCancelActiveRun'];
  requestPermission?: () => Promise<void>;
  runningAgentNames?: string[];
  messages?: AssistantMessage[];
  aiConsentGranted?: boolean;
  onSwitchToText?: (draft?: string) => void;
}

function OverlayHarness({
  recognition,
  synthesis,
  monitor,
  onSubmitMessage,
  onCancelActiveRun = vi.fn(),
  requestPermission = vi.fn(async () => undefined),
  runningAgentNames = [],
  messages = [],
  aiConsentGranted = true,
  onSwitchToText = vi.fn(),
}: HarnessProps) {
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState(aiConsentGranted);
  const voice = useVoiceConversation({
    onSubmitMessage,
    onCancelActiveRun,
    recognitionProvider: recognition,
    synthesisProvider: synthesis,
    requestMicrophonePermission: requestPermission,
    continuousConversation: true,
    audioLevelEnabled: true,
    bargeInEnabled: false,
    createAudioLevelMonitor: (opts: AudioLevelMonitorOptions) => {
      monitor.onLevel = opts.onLevel;
      monitor.onSpectrum = opts.onSpectrum ?? null;
      return monitor;
    },
    initialPreferences: {
      handsFreeSilenceMs: 600,
    },
  });

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          void voice.startSession();
        }}
      >
        Voice
      </button>
      <AdvancedVoiceOverlay
        open={open}
        voice={voice}
        messages={messages}
        aiConsentGranted={consent}
        onConsentChange={setConsent}
        runningAgentNames={runningAgentNames}
        onClose={() => {
          voice.endSession();
          setOpen(false);
        }}
        onSwitchToText={onSwitchToText}
      />
    </div>
  );
}

function setup(overrides: Partial<HarnessProps> = {}) {
  const recognition = overrides.recognition ?? new FakeRecognitionProvider();
  const synthesis = overrides.synthesis ?? new FakeSynthesisProvider();
  const monitor = overrides.monitor ?? new FakeAudioMonitor();
  const onSubmitMessage =
    overrides.onSubmitMessage ??
    vi.fn(async (): Promise<VoiceSubmissionOutcome> => ({
      ok: true,
      response: makeResponse(),
    }));
  const requestPermission = overrides.requestPermission ?? vi.fn(async () => undefined);
  const onSwitchToText = overrides.onSwitchToText ?? vi.fn();

  const view = render(
    <OverlayHarness
      {...overrides}
      recognition={recognition}
      synthesis={synthesis}
      monitor={monitor}
      onSubmitMessage={onSubmitMessage}
      requestPermission={requestPermission}
      onSwitchToText={onSwitchToText}
    />,
  );
  return { ...view, recognition, synthesis, monitor, onSubmitMessage, requestPermission, onSwitchToText };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('AdvancedVoiceOverlay (minimal waveform mode)', () => {
  it('renders a minimal waveform with no orb and runs the continuous Listening → Thinking → Speaking → Listening loop', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    let resolveSubmit!: (outcome: VoiceSubmissionOutcome) => void;
    const onSubmitMessage = vi.fn(
      () =>
        new Promise<VoiceSubmissionOutcome>((resolve) => {
          resolveSubmit = resolve;
        }),
    );

    const { recognition, synthesis, monitor } = setup({
      onSubmitMessage,
      runningAgentNames: ['Safety Agent', 'Symptom Analysis Agent'],
    });

    await user.click(screen.getByRole('button', { name: 'Voice' }));
    await flush();

    // Minimal waveform present, legacy orb removed, only Mute & End in bottom footer.
    expect(screen.queryByTestId('advanced-voice-orb')).not.toBeInTheDocument();
    expect(screen.getByTestId('advanced-voice-waveform')).toBeInTheDocument();
    expect(screen.getAllByTestId('voice-waveform-bar')).toHaveLength(9);
    expect(screen.getByTestId('advanced-voice-mute-button')).toBeInTheDocument();
    expect(screen.getByTestId('advanced-voice-end-button')).toBeInTheDocument();
    expect(screen.queryByTestId('advanced-voice-transcript-drawer')).not.toBeInTheDocument();

    // Reacts to real microphone frequency bands & RMS amplitude.
    expect(screen.getByTestId('advanced-voice-overlay')).toHaveAttribute('data-status', 'LISTENING');
    expect(screen.getByTestId('advanced-voice-mic-badge')).toHaveTextContent(/Mic on/i);
    const barHeightsBefore = screen
      .getAllByTestId('voice-waveform-bar')
      .map((el) => parseInt((el as HTMLElement).style.height, 10));

    act(() => {
      monitor.emit(0.72, [0.3, 0.5, 0.8, 0.95, 1, 0.9, 0.75, 0.45, 0.25]);
    });
    expect(screen.getByTestId('advanced-voice-waveform')).toHaveAttribute('data-mic-level', '0.72');
    const barHeightsAfter = screen
      .getAllByTestId('voice-waveform-bar')
      .map((el) => parseInt((el as HTMLElement).style.height, 10));
    expect(barHeightsAfter[4]).toBeGreaterThan(barHeightsBefore[4]);

    // Natural quiet pauses emitting "no-speech" stay calmly in Listening.
    act(() => {
      recognition.emitError(createVoiceError('no-speech'));
    });
    expect(screen.getByTestId('advanced-voice-overlay')).toHaveAttribute('data-status', 'LISTENING');

    // Final utterance auto-submits after silence pause (no manual Send / review card).
    act(() => {
      recognition.emitFinal('I have had a mild fever since morning', 0.45);
    });
    act(() => {
      vi.advanceTimersByTime(650);
    });
    await flush();

    expect(onSubmitMessage).toHaveBeenCalledTimes(1);
    expect(onSubmitMessage).toHaveBeenCalledWith('I have had a mild fever since morning', 'en-IN');
    expect(screen.getByTestId('advanced-voice-waveform')).toHaveAttribute('data-mode', 'thinking');
    expect(screen.getByTestId('advanced-voice-status')).toHaveTextContent(/Thinking/i);
    expect(screen.getByTestId('advanced-voice-status')).toHaveTextContent(
      /Safety Agent.*Symptom Analysis Agent/i,
    );

    // Backend responds -> Speaking.
    await act(async () => {
      resolveSubmit({ ok: true, response: makeResponse() });
    });
    await flush();
    expect(screen.getByTestId('advanced-voice-waveform')).toHaveAttribute('data-mode', 'speaking');
    expect(synthesis.speak).toHaveBeenCalledTimes(1);

    // Speech finishes -> automatically resumes Listening.
    act(() => {
      synthesis.finishCurrent();
    });
    await flush();
    expect(screen.getByTestId('advanced-voice-overlay')).toHaveAttribute('data-status', 'LISTENING');
    expect(recognition.start).toHaveBeenCalledTimes(2);
  });

  it('supports mute/unmute, language switching, and full resource cleanup on End Conversation', async () => {
    const user = userEvent.setup();
    const { recognition, synthesis, monitor } = setup();

    await user.click(screen.getByRole('button', { name: 'Voice' }));
    await flush();

    await user.click(screen.getByTestId('advanced-voice-mute-button'));
    expect(screen.getByTestId('advanced-voice-mic-badge')).toHaveTextContent(/Mic muted/i);
    expect(screen.getByTestId('advanced-voice-waveform')).toHaveAttribute('data-mode', 'muted');
    expect(recognition.abort).toHaveBeenCalled();
    expect(monitor.stop).toHaveBeenCalled();

    await user.click(screen.getByTestId('advanced-voice-mute-button'));
    await flush();
    expect(screen.getByTestId('advanced-voice-mic-badge')).toHaveTextContent(/Mic on/i);
    expect(recognition.start).toHaveBeenCalledTimes(2);

    await user.selectOptions(screen.getByLabelText(/voice language/i), 'te-IN');
    await flush();
    expect(recognition.lastOptions?.locale).toBe('te-IN');

    await user.click(screen.getByTestId('advanced-voice-end-button'));
    expect(screen.queryByTestId('advanced-voice-overlay')).not.toBeInTheDocument();
    expect(recognition.abort).toHaveBeenCalled();
    expect(synthesis.stop).toHaveBeenCalled();
    expect(monitor.stop).toHaveBeenCalled();
  });

  it('interrupts speaking immediately when clicking the waveform and toggles optional transcript drawer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { recognition, synthesis } = setup({
      messages: [
        {
          id: 'u1',
          role: 'USER',
          content: 'What causes dizziness?',
          createdAt: '2026-12-29T00:00:00.000Z',
        },
        {
          id: 'a1',
          role: 'ASSISTANT',
          content: 'Dizziness can have many causes including dehydration.',
          createdAt: '2026-12-29T00:00:01.000Z',
        },
      ],
    });

    await user.click(screen.getByRole('button', { name: 'Voice' }));
    await flush();

    // Optional transcript is hidden until toggled.
    expect(screen.queryByTestId('advanced-voice-transcript-drawer')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /show transcript/i }));
    expect(screen.getByTestId('advanced-voice-transcript-drawer')).toBeInTheDocument();
    expect(screen.getByText('What causes dizziness?')).toBeInTheDocument();
    expect(screen.getByText(/including dehydration/i)).toBeInTheDocument();

    act(() => {
      recognition.emitFinal('What causes dizziness', 0.9);
    });
    act(() => {
      vi.advanceTimersByTime(650);
    });
    await flush();
    expect(screen.getByTestId('advanced-voice-overlay')).toHaveAttribute('data-status', 'SPEAKING');

    // Tapping the central waveform interrupts speech immediately and resumes listening.
    await user.click(screen.getByTestId('advanced-voice-waveform'));
    await flush();
    expect(synthesis.stop).toHaveBeenCalled();
    expect(screen.getByTestId('advanced-voice-overlay')).toHaveAttribute('data-status', 'LISTENING');
  });

  it('surfaces real emergency escalation guidance and handles unsupported browser fallback', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { recognition } = setup({
      onSubmitMessage: vi.fn(async () => ({
        ok: true,
        response: makeResponse({
          responseType: 'EMERGENCY_ESCALATION',
          emergencyAlertTriggered: true,
          emergencyGuidance: 'Call emergency services immediately.',
        }),
      })),
    });

    await user.click(screen.getByRole('button', { name: 'Voice' }));
    await flush();

    act(() => {
      recognition.emitFinal('I have severe chest pain', 0.95);
    });
    act(() => {
      vi.advanceTimersByTime(650);
    });
    await flush();

    expect(screen.getByTestId('advanced-voice-emergency-banner')).toHaveTextContent(
      /Call emergency services immediately/i,
    );

    const unsupportedRecognition = new FakeRecognitionProvider();
    unsupportedRecognition.supported = false;
    const unsupported = setup({ recognition: unsupportedRecognition });
    await user.click(unsupported.getAllByRole('button', { name: 'Voice' })[1]);
    await flush();
    expect(unsupported.getByText(/Voice mode unavailable in this browser/i)).toBeInTheDocument();
  });
});
