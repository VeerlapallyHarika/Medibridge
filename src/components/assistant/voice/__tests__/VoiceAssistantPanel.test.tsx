import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantResponse } from '@/types/ai';
import {
  useVoiceConversation,
  type UseVoiceConversationOptions,
  type VoiceSubmissionOutcome,
} from '@/hooks/useVoiceConversation';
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
import { VoiceAssistantPanel } from '../VoiceAssistantPanel';

class PanelRecognitionProvider implements SpeechRecognitionProvider {
  readonly kind = 'panel-fake-recognition';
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
    if (!this.lastOptions) throw new Error('Not started');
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

class PanelSynthesisProvider implements SpeechSynthesisProvider {
  readonly kind = 'panel-fake-synthesis';
  supported = true;
  active = false;
  paused = false;
  spoken: Array<{ text: string; options: SpeechSynthesisSpeakOptions }> = [];
  voices: SpeechSynthesisVoiceInfo[] = [
    { name: 'English India', lang: 'en-IN', default: true, localService: true },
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
}

function makeResponse(): AssistantResponse {
  return {
    conversationId: 'conv-voice',
    runId: 'run-voice',
    runStatus: 'COMPLETED',
    message: {
      id: 'msg-voice',
      role: 'ASSISTANT',
      content: 'Rest and drink fluids.',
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
    summary: 'Rest and drink fluids.',
    keyPoints: ['Monitor your temperature.'],
    limitations: [],
    nextSteps: ['Contact a clinician if fever persists.'],
    questionsForDoctor: [],
    recommendedSpecialties: [],
    structuredOutput: {},
    disclaimer: 'Not a diagnosis.',
    retentionDays: 30,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

interface HarnessProps {
  recognition: PanelRecognitionProvider;
  synthesis: PanelSynthesisProvider;
  onSubmitMessage: UseVoiceConversationOptions['onSubmitMessage'];
  onCancelActiveRun?: UseVoiceConversationOptions['onCancelActiveRun'];
  requestPermission?: () => Promise<void>;
  aiConsentGranted?: boolean;
  onUseTextChat?: (text?: string) => void;
  onClose?: () => void;
}

function VoicePanelHarness({
  recognition,
  synthesis,
  onSubmitMessage,
  onCancelActiveRun = vi.fn(),
  requestPermission = vi.fn(async () => undefined),
  aiConsentGranted = true,
  onUseTextChat = vi.fn(),
  onClose,
}: HarnessProps) {
  const [consent, setConsent] = useState(aiConsentGranted);
  const voice = useVoiceConversation({
    onSubmitMessage,
    onCancelActiveRun,
    recognitionProvider: recognition,
    synthesisProvider: synthesis,
    requestMicrophonePermission: requestPermission,
    bargeInEnabled: false,
  });

  return (
    <div>
      <label>
        <input
          type="checkbox"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
        />
        Allow AI
      </label>
      <VoiceAssistantPanel
        voice={voice}
        aiConsentGranted={consent}
        onUseTextChat={onUseTextChat}
        onClose={onClose}
      />
    </div>
  );
}

function renderPanel(overrides: Partial<HarnessProps> = {}) {
  const recognition = overrides.recognition ?? new PanelRecognitionProvider();
  const synthesis = overrides.synthesis ?? new PanelSynthesisProvider();
  const onSubmitMessage =
    overrides.onSubmitMessage ??
    vi.fn(async (): Promise<VoiceSubmissionOutcome> => ({
      ok: true,
      response: makeResponse(),
    }));
  const onUseTextChat = overrides.onUseTextChat ?? vi.fn();
  const requestPermission = overrides.requestPermission ?? vi.fn(async () => undefined);

  const utils = render(
    <VoicePanelHarness
      {...overrides}
      recognition={recognition}
      synthesis={synthesis}
      onSubmitMessage={onSubmitMessage}
      onUseTextChat={onUseTextChat}
      requestPermission={requestPermission}
    />,
  );
  return { ...utils, recognition, synthesis, onSubmitMessage, onUseTextChat, requestPermission };
}

async function startVoice(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /start voice/i }));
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

describe('VoiceAssistantPanel', () => {
  it('shows unsupported-browser fallback, language limitations, privacy note and consent hint without requesting permission', async () => {
    const user = userEvent.setup();
    const recognition = new PanelRecognitionProvider();
    recognition.supported = false;
    const requestPermission = vi.fn(async () => undefined);
    const onUseTextChat = vi.fn();
    renderPanel({
      recognition,
      requestPermission,
      onUseTextChat,
      aiConsentGranted: false,
    });

    expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute('data-status', 'IDLE');
    expect(
      screen.getByRole('alert'),
    ).toHaveTextContent(/Speech recognition is not supported in this browser/i);
    expect(screen.getByRole('button', { name: /start voice/i })).toBeDisabled();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(screen.getByTestId('voice-assistant-panel')).not.toHaveTextContent(/Allow AI/i);
    expect(screen.getByText(/No raw microphone audio is recorded/i)).toBeInTheDocument();
    expect(screen.getByText(/Automatic language detection is not provided/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /switch to text chat/i }));
    expect(onUseTextChat).toHaveBeenCalledTimes(1);
  });

  it('reports microphone permission errors with recovery actions and never shows the mic as live', async () => {
    const user = userEvent.setup();
    const requestPermission = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(createVoiceError('permission-denied'));
    const onUseTextChat = vi.fn();
    const { recognition } = renderPanel({ requestPermission, onUseTextChat });

    await startVoice(user);
    await flush();

    expect(screen.getByRole('alert')).toHaveTextContent(/microphone/i);
    expect(screen.queryByTestId('voice-mic-indicator')).not.toBeInTheDocument();
    expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute('data-status', 'ERROR');
    expect(recognition.start).not.toHaveBeenCalled();

    // Recovery action retries the explicit permission request.
    await user.click(screen.getByRole('button', { name: /try again/i }));
    await flush();
    expect(requestPermission).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute('data-status', 'LISTENING');
    expect(screen.getByTestId('voice-mic-indicator')).toBeInTheDocument();

    // Fallback to text chat is always available from the error alert.
    const errorPanel = renderPanel({
      requestPermission: vi.fn(async () => {
        throw createVoiceError('microphone-unavailable');
      }),
    });
    await user.click(errorPanel.getByRole('button', { name: /start voice/i }));
    await flush();
    await user.click(errorPanel.getByRole('button', { name: /switch to text chat/i }));
    expect(errorPanel.onUseTextChat).toHaveBeenCalled();
  });

  it('supports manual review: editable transcript, low-confidence warning, confirm and duplicate prevention', async () => {
    const user = userEvent.setup();
    let resolveSubmit!: (outcome: VoiceSubmissionOutcome) => void;
    const submitPromise = new Promise<VoiceSubmissionOutcome>((resolve) => {
      resolveSubmit = resolve;
    });
    const onSubmitMessage = vi.fn(() => submitPromise);
    const { recognition } = renderPanel({ onSubmitMessage });

    await startVoice(user);
    await flush();

    // Live partial results are visibly not sent and there is no send button yet.
    act(() => {
      recognition.emitInterim('I take metfor');
    });
    expect(screen.getByTestId('voice-live-transcript')).toHaveTextContent('I take metfor');
    expect(screen.getByTestId('voice-live-transcript')).toHaveTextContent(/not sent yet/i);
    expect(screen.queryByRole('button', { name: /send message/i })).not.toBeInTheDocument();
    expect(onSubmitMessage).not.toHaveBeenCalled();

    // A low-confidence final result moves to review, with no auto-send.
    act(() => {
      recognition.emitFinal('I take metfor 500 mg', 0.35);
    });
    expect(screen.getByTestId('voice-transcript-review')).toBeInTheDocument();
    expect(screen.getByTestId('voice-low-confidence-warning')).toHaveTextContent(/Low-confidence/i);
    expect(screen.getByText(/translated or auto-corrected/i)).toBeInTheDocument();

    const editor = screen.getByLabelText(/review transcript before sending/i);
    await user.clear(editor);
    await user.type(editor, 'I take metformin 500 mg');
    expect(screen.getByText(/Edited by you/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /send message/i }));

    // While the existing pipeline runs, the controls expose cancellation and no send button.
    expect(screen.getByRole('button', { name: /cancel request/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /send message/i })).not.toBeInTheDocument();
    expect(onSubmitMessage).toHaveBeenCalledTimes(1);
    expect(onSubmitMessage).toHaveBeenCalledWith('I take metformin 500 mg', 'en-IN');

    // Rapid repeated confirms cannot enqueue a second message.
    expect(screen.queryByRole('button', { name: /send message/i })).not.toBeInTheDocument();
    expect(onSubmitMessage).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSubmit({ ok: true, response: makeResponse() });
    });
    await flush();
    expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute('data-status', 'SPEAKING');
    expect(screen.getByRole('button', { name: /pause/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /stop speaking/i })).toBeInTheDocument();
  });

  it('never fires hands-free submission without silence and lets the user edit and confirm instead', async () => {
    const user = userEvent.setup();
    const onSubmitMessage = vi.fn(async (): Promise<VoiceSubmissionOutcome> => ({
      ok: true,
      response: makeResponse(),
    }));
    const { recognition } = renderPanel({ onSubmitMessage });

    await startVoice(user);
    await flush();

    const handsFree = screen.getByRole('switch', { name: /hands-free auto-send/i });
    expect(handsFree).toHaveAttribute('aria-checked', 'false');
    await user.click(handsFree);
    expect(handsFree).toHaveAttribute('aria-checked', 'true');
    const silenceSelect = screen.getByRole('combobox', { name: /auto-send after silence/i });
    expect(silenceSelect).toBeInTheDocument();

    await user.selectOptions(silenceSelect, '2500');
    expect(silenceSelect).toHaveValue('2500');

    act(() => {
      recognition.emitInterim('I have a rash');
    });
    expect(onSubmitMessage).not.toHaveBeenCalled();
    expect(screen.getByTestId('voice-live-transcript')).toHaveTextContent('I have a rash');

    // Turning hands-free off during a pending final moves it to manual review.
    act(() => {
      recognition.emitFinal('I have a rash', 0.9);
    });
    expect(screen.getByTestId('voice-hands-free-countdown')).toHaveTextContent(/Hands-free mode/i);
    await user.click(handsFree);
    expect(screen.getByTestId('voice-transcript-review')).toBeInTheDocument();
    expect(screen.getByLabelText(/review transcript before sending/i)).toHaveValue('I have a rash');
    expect(onSubmitMessage).not.toHaveBeenCalled();

    // Speak again discards the transcript and returns to live listening.
    await user.click(screen.getByRole('button', { name: /speak again/i }));
    expect(screen.getByTestId('voice-live-transcript')).toBeInTheDocument();
    expect(recognition.start).toHaveBeenCalledTimes(2);
  });

  it('switches language manually, carries it into the next turn, and keeps consent untouched', async () => {
    const user = userEvent.setup();
    const onSubmitMessage = vi.fn(async (): Promise<VoiceSubmissionOutcome> => ({
      ok: true,
      response: makeResponse(),
    }));
    const { recognition, requestPermission } = renderPanel({
      onSubmitMessage,
      aiConsentGranted: false,
    });

    const selector = screen.getByLabelText(/voice language/i);
    expect(selector).toHaveValue('en-IN');
    await user.selectOptions(selector, 'hi-IN');
    expect(selector).toHaveValue('hi-IN');
    expect(screen.getByText(/not auto-detected/i)).toBeInTheDocument();

    await startVoice(user);
    await flush();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(recognition.lastOptions?.locale).toBe('hi-IN');
    // Voice checkboxes never grant the AI consent checkbox.
    expect(screen.getByRole('checkbox', { name: /allow ai/i })).not.toBeChecked();

    act(() => {
      recognition.emitFinal('मुझे सिरदर्द है', 0.92);
    });
    expect(screen.getByTestId('voice-transcript-review')).toHaveTextContent('हिन्दी (hi-IN)');

    await user.click(screen.getByRole('button', { name: /send message/i }));
    await flush();
    expect(onSubmitMessage).toHaveBeenCalledWith('मुझे सिरदर्द है', 'hi-IN');

    // Switching language while interrupted applies to the next listening turn.
    await user.click(screen.getByRole('button', { name: /stop speaking/i }));
    await user.selectOptions(screen.getByLabelText(/voice language/i), 'te-IN');
    expect(screen.getByLabelText(/voice language/i)).toHaveValue('te-IN');
    await user.click(screen.getByRole('button', { name: /continue listening/i }));
    await flush();
    expect(recognition.lastOptions?.locale).toBe('te-IN');
  });

  it('supports TTS pause/resume/stop, replay, interruption and explicit continue listening', async () => {
    const user = userEvent.setup();
    const { recognition, synthesis } = renderPanel();
    await startVoice(user);
    await flush();

    act(() => {
      recognition.emitFinal('I have a headache', 0.9);
    });
    await user.click(screen.getByRole('button', { name: /send message/i }));
    await flush();

    expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute('data-status', 'SPEAKING');
    expect(synthesis.speak).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /^pause$/i }));
    expect(synthesis.pause).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /resume/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /resume/i }));
    expect(synthesis.resume).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /interrupt & speak/i }));
    expect(synthesis.stop).toHaveBeenCalled();
    expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute('data-status', 'LISTENING');

    // Finishing a listening turn and submitting again produces a replayable response.
    act(() => {
      recognition.emitFinal('My headache is better', 0.9);
    });
    await user.click(screen.getByRole('button', { name: /send message/i }));
    await flush();
    expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute('data-status', 'SPEAKING');

    // Stop speaking preserves the response and offers Replay/Continue.
    await user.click(screen.getByRole('button', { name: /stop speaking/i }));
    expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute(
      'data-status',
      'INTERRUPTED',
    );
    expect(synthesis.spoken).toHaveLength(2);
    expect(screen.getByRole('button', { name: /replay response/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /replay response/i }));
    await flush();
    expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute('data-status', 'SPEAKING');
    expect(synthesis.spoken).toHaveLength(3);
    expect(synthesis.spoken[2].text).toBe(synthesis.spoken[1].text);

    // Recognition error recovery surfaces the error and retry action.
    act(() => {
      synthesis.spoken[synthesis.spoken.length - 1]?.options.handlers.onEnd?.();
    });
    await flush();
    act(() => {
      recognition.emitError(createVoiceError('network'));
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/speech recognition service|connection/i);
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  it('shows silenced mic and transcript-preserving fallback for no-speech and stops on End voice', async () => {
    const user = userEvent.setup();
    const { recognition, synthesis } = renderPanel();
    await startVoice(user);
    await flush();

    expect(screen.getByTestId('voice-mic-indicator')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /stop & review/i }));
    expect(screen.queryByTestId('voice-mic-indicator')).not.toBeInTheDocument();
    // Empty stop becomes an explicit no-speech error with text fallback, not a blank submit.
    expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute('data-status', 'ERROR');
    expect(screen.getByText(/didn't catch any speech|could not hear|no speech/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /try again/i }));
    await flush();
    expect(screen.getByTestId('voice-mic-indicator')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /end voice/i }));
    expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute('data-status', 'IDLE');
    expect(recognition.abort).toHaveBeenCalled();
    expect(synthesis.stop).toHaveBeenCalled();
  });

  it('preserves the transcript when the backend submit fails and avoids conflicting retry controls', async () => {
    const user = userEvent.setup();
    const onSubmitMessage = vi
      .fn<UseVoiceConversationOptions['onSubmitMessage']>()
      .mockResolvedValueOnce({ ok: false, errorMessage: 'Backend is offline' })
      .mockResolvedValueOnce({ ok: true, response: makeResponse() });
    const { recognition, onUseTextChat } = renderPanel({ onSubmitMessage });

    await startVoice(user);
    await flush();
    act(() => {
      recognition.emitFinal('Take my BP medicine daily', 0.9);
    });
    await user.click(screen.getByRole('button', { name: /send message/i }));
    await flush();

    expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute('data-status', 'ERROR');
    expect(screen.getByTestId('voice-submit-failed')).toHaveTextContent(
      'Take my BP medicine daily',
    );
    expect(screen.getByTestId('voice-submit-failed')).toHaveTextContent(/Backend is offline/i);
    // The generic error alert would offer "Try again", which would discard the transcript; it must
    // stay hidden in favor of the preserved-transcript retry controls.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /try sending again/i }));
    await flush();
    expect(onSubmitMessage).toHaveBeenCalledTimes(2);
    expect(onSubmitMessage).toHaveBeenLastCalledWith('Take my BP medicine daily', 'en-IN');
    expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute('data-status', 'SPEAKING');

    // The text-chat fallback receives the preserved transcript.
    const failedAgain = renderPanel({
      onSubmitMessage: vi.fn(async () => ({ ok: false, errorMessage: 'Still offline' })),
    });
    await user.click(failedAgain.getByRole('button', { name: /start voice/i }));
    await flush();
    act(() => {
      failedAgain.recognition.emitFinal('Take my BP medicine daily', 0.9);
    });
    await user.click(failedAgain.getByRole('button', { name: /send message/i }));
    await flush();
    await user.click(failedAgain.getByRole('button', { name: /edit in text chat/i }));
    expect(failedAgain.onUseTextChat).toHaveBeenCalledWith('Take my BP medicine daily');
    expect(onUseTextChat).not.toHaveBeenCalled();
  });

  it('stays usable when TTS is unavailable: shows a disabled toggle, a clear notice and text replies', async () => {
    const user = userEvent.setup();
    const synthesis = new PanelSynthesisProvider();
    synthesis.supported = false;
    const { recognition } = renderPanel({ synthesis });

    expect(screen.getByRole('switch', { name: /speak assistant replies aloud/i })).toBeDisabled();
    expect(
      screen.getByText(/Spoken replies are not supported in this browser/i),
    ).toBeInTheDocument();

    await startVoice(user);
    await flush();
    act(() => {
      recognition.emitFinal('I have a mild cold', 0.9);
    });
    await user.click(screen.getByRole('button', { name: /send message/i }));
    await flush();

    expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute('data-status', 'LISTENING');
    expect(screen.getByTestId('voice-notice')).toHaveTextContent(
      /Spoken responses are not supported/i,
    );
    expect(screen.queryByRole('button', { name: /stop speaking/i })).not.toBeInTheDocument();
    expect(synthesis.speak).not.toHaveBeenCalled();
  });

  it('shows a dismissible interrupted notice when returning from a hidden tab and requires Continue', async () => {
    const user = userEvent.setup();
    const { recognition } = renderPanel();
    await startVoice(user);
    await flush();

    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute(
        'data-status',
        'INTERRUPTED',
      );
      expect(screen.getByTestId('voice-notice')).toBeInTheDocument();

      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await flush();
      expect(recognition.start).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole('button', { name: /continue listening/i }));
      await flush();
      expect(screen.getByTestId('voice-status-indicator')).toHaveAttribute('data-status', 'LISTENING');
      expect(recognition.start).toHaveBeenCalledTimes(2);
    } finally {
      delete (document as unknown as Record<string, unknown>).hidden;
    }
  });
});
