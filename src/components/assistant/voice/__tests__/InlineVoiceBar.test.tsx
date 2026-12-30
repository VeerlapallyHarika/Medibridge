import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantResponse } from '@/types/ai';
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
import { InlineVoiceBar } from '../InlineVoiceBar';

class FakeRecognitionProvider implements SpeechRecognitionProvider {
  readonly kind = 'inline-fake-recognition';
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
  readonly kind = 'inline-fake-synthesis';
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
  pause = vi.fn();
  resume = vi.fn();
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

function makeResponse(summary = 'Rest and drink plenty of fluids.'): AssistantResponse {
  return {
    conversationId: 'conv-1',
    runId: 'run-1',
    runStatus: 'COMPLETED',
    message: {
      id: 'msg-1',
      role: 'ASSISTANT',
      content: summary,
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
    summary,
    keyPoints: [],
    limitations: [],
    nextSteps: [],
    questionsForDoctor: [],
    recommendedSpecialties: [],
    structuredOutput: {},
    disclaimer: 'Not a diagnosis.',
    retentionDays: 30,
    createdAt: '2026-12-29T00:00:00.000Z',
  };
}

function Harness({
  recognition,
  synthesis,
  monitor,
  onSubmitMessage,
  requestPermission = async () => undefined,
  runningAgentNames = [],
}: {
  recognition: FakeRecognitionProvider;
  synthesis: FakeSynthesisProvider;
  monitor: FakeAudioMonitor;
  onSubmitMessage: UseVoiceConversationOptions['onSubmitMessage'];
  requestPermission?: () => Promise<void>;
  runningAgentNames?: string[];
}) {
  const voice = useVoiceConversation({
    onSubmitMessage,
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
    initialPreferences: { handsFreeSilenceMs: 600 },
  });

  return (
    <div>
      <button type="button" onClick={() => void voice.startSession()}>
        Start mic
      </button>
      <InlineVoiceBar voice={voice} runningAgentNames={runningAgentNames} />
    </div>
  );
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

describe('InlineVoiceBar', () => {
  it('stays hidden until voice starts, then runs inline Listening → Thinking → Speaking → Listening', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const recognition = new FakeRecognitionProvider();
    const synthesis = new FakeSynthesisProvider();
    const monitor = new FakeAudioMonitor();
    let resolveSubmit!: (outcome: VoiceSubmissionOutcome) => void;
    const onSubmitMessage = vi.fn(
      () =>
        new Promise<VoiceSubmissionOutcome>((resolve) => {
          resolveSubmit = resolve;
        }),
    );

    render(
      <Harness
        recognition={recognition}
        synthesis={synthesis}
        monitor={monitor}
        onSubmitMessage={onSubmitMessage}
        runningAgentNames={['Safety Agent', 'Symptom Analysis Agent']}
      />,
    );

    expect(screen.queryByTestId('inline-voice-bar')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Start mic' }));
    await flush();

    const bar = screen.getByTestId('inline-voice-bar');
    expect(bar).toHaveAttribute('data-status', 'LISTENING');
    expect(bar).toHaveTextContent('Listening…');

    act(() => {
      monitor.emit(0.6, [0.4, 0.7, 0.9, 0.7, 0.4, 0.3, 0.2, 0.1, 0.1]);
      recognition.emitInterim('I have mild');
    });
    expect(screen.getByTestId('inline-voice-waveform')).toHaveAttribute('data-mic-level', '0.60');
    expect(bar).toHaveTextContent('I have mild');

    act(() => {
      recognition.emitFinal('I have mild cough', 0.92);
    });
    act(() => {
      vi.advanceTimersByTime(650);
    });
    await flush();

    expect(onSubmitMessage).toHaveBeenCalledWith('I have mild cough', 'en-IN');
    expect(bar).toHaveTextContent(/Thinking · Safety Agent, Symptom Analysis Agent/i);

    await act(async () => {
      resolveSubmit({ ok: true, response: makeResponse('Warm fluids can soothe a mild cough.') });
    });
    await flush();

    expect(bar).toHaveAttribute('data-status', 'SPEAKING');
    expect(bar).toHaveTextContent('Speaking…');
    expect(synthesis.speak).toHaveBeenCalledTimes(1);

    // Interrupt stops speech immediately and resumes listening.
    await user.click(screen.getByTestId('inline-voice-interrupt-button'));
    await flush();
    expect(synthesis.stop).toHaveBeenCalled();
    expect(bar).toHaveAttribute('data-status', 'LISTENING');
  });

  it('supports mute/unmute, language switching, error retry, and clean end', async () => {
    const user = userEvent.setup();
    const recognition = new FakeRecognitionProvider();
    const synthesis = new FakeSynthesisProvider();
    const monitor = new FakeAudioMonitor();
    const requestPermission = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(createVoiceError('permission-denied'))
      .mockResolvedValueOnce(undefined);

    render(
      <Harness
        recognition={recognition}
        synthesis={synthesis}
        monitor={monitor}
        onSubmitMessage={vi.fn(async () => ({ ok: true, response: makeResponse() }))}
        requestPermission={requestPermission}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Start mic' }));
    await flush();
    expect(screen.getByTestId('inline-voice-bar')).toHaveAttribute('data-status', 'ERROR');

    await user.click(screen.getByRole('button', { name: /Retry/i }));
    await flush();
    expect(screen.getByTestId('inline-voice-bar')).toHaveAttribute('data-status', 'LISTENING');

    await user.click(screen.getByTestId('inline-voice-mute-button'));
    expect(screen.getByTestId('inline-voice-bar')).toHaveAttribute('data-muted', 'true');
    expect(screen.getByTestId('inline-voice-bar')).toHaveTextContent(/Microphone muted/i);
    expect(monitor.stop).toHaveBeenCalled();

    await user.click(screen.getByTestId('inline-voice-mute-button'));
    await flush();
    expect(screen.getByTestId('inline-voice-bar')).toHaveAttribute('data-muted', 'false');

    await user.selectOptions(screen.getByLabelText(/voice language/i), 'hi-IN');
    await flush();
    expect(recognition.lastOptions?.locale).toBe('hi-IN');

    await user.click(screen.getByTestId('inline-voice-end-button'));
    expect(screen.queryByTestId('inline-voice-bar')).not.toBeInTheDocument();
    expect(recognition.abort).toHaveBeenCalled();
    expect(synthesis.stop).toHaveBeenCalled();
    expect(monitor.stop).toHaveBeenCalled();
  });
});
