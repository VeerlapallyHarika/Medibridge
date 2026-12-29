import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UseVoiceConversationOptions, UseVoiceConversationResult } from '@/hooks/useVoiceConversation';
import { createInitialVoiceSessionState } from '@/services/voice/voiceSessionMachine';
import { detectVoiceCapabilities } from '@/services/voice/voiceCapabilities';
import type { AssistantResponse } from '@/types/ai';
import { MultiAgentAssistantPage } from '../MultiAgentAssistantPage';

const assistantMock = vi.hoisted(() => ({
  getStatus: vi.fn(),
  listConversations: vi.fn(),
  listMessages: vi.fn(),
  listConversationReports: vi.fn(),
  getConversationWorkflow: vi.fn(),
  getRunWorkflow: vi.fn(),
  streamConversationWorkflow: vi.fn(),
  sendMessage: vi.fn(),
  uploadReportAndMessage: vi.fn(),
  cancelActiveRun: vi.fn(),
  createConversation: vi.fn(),
  deleteConversation: vi.fn(),
}));

const voiceMock = vi.hoisted(() => ({
  options: null as UseVoiceConversationOptions | null,
  result: null as UseVoiceConversationResult | null,
}));

vi.mock('@/services/api/assistantService', () => ({ assistantService: assistantMock }));

vi.mock('@/components/layout/PortalNavContext', () => ({
  usePortalNavigation: () => ({ openNavigation: vi.fn() }),
}));

vi.mock('@/hooks/useVoiceConversation', () => ({
  useVoiceConversation: (options: UseVoiceConversationOptions) => {
    voiceMock.options = options;
    return voiceMock.result;
  },
}));

function createFakeVoiceResult(): UseVoiceConversationResult {
  return {
    state: createInitialVoiceSessionState(),
    capabilities: detectVoiceCapabilities([], {
      recognitionSupported: true,
      synthesisSupported: true,
      microphonePermissionApiSupported: true,
      bargeInDetectionSupported: false,
    }),
    isMicrophoneLive: false,
    isCancellingRun: false,
    micLevel: 0,
    micBands: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    speechPulse: 0,
    emergencyEscalation: null,
    startSession: vi.fn(async () => undefined),
    endSession: vi.fn(),
    stopListening: vi.fn(),
    retryListening: vi.fn(),
    editTranscript: vi.fn(),
    confirmTranscript: vi.fn(),
    cancelReview: vi.fn(),
    setLanguage: vi.fn(),
    setHandsFree: vi.fn(),
    setHandsFreeSilenceMs: vi.fn(),
    setMuted: vi.fn(),
    toggleMute: vi.fn(),
    setSpeakResponses: vi.fn(),
    pauseSpeech: vi.fn(),
    resumeSpeech: vi.fn(),
    stopSpeaking: vi.fn(),
    replaySpeech: vi.fn(),
    resumeAfterInterrupt: vi.fn(),
    interruptAndListen: vi.fn(),
    cancelActiveRun: vi.fn(async () => undefined),
    clearNotice: vi.fn(),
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

function setupDefaultMocks() {
  assistantMock.getStatus.mockResolvedValue({
    enabled: true,
    featureMessage: '',
    emergencyScreeningDisclosure: 'Emergency disclosure',
    aiConsentDisclosure: 'AI consent disclosure',
    retentionPolicy: 'Retention policy',
  });
  assistantMock.listConversations.mockResolvedValue([
    {
      id: 'conv-1',
      title: 'Existing health chat',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      messageCount: 0,
    },
  ]);
  assistantMock.listMessages.mockResolvedValue([]);
  assistantMock.listConversationReports.mockResolvedValue([]);
  assistantMock.getConversationWorkflow.mockResolvedValue({
    conversationId: 'conv-1',
    runId: null,
    runStatus: null,
    live: false,
    agents: [],
  });
  assistantMock.getRunWorkflow.mockResolvedValue({
    conversationId: 'conv-1',
    runId: 'run-1',
    runStatus: 'COMPLETED',
    live: false,
    agents: [],
  });
  assistantMock.streamConversationWorkflow.mockReturnValue(() => undefined);
  assistantMock.createConversation.mockResolvedValue({
    id: 'conv-2',
    title: 'New health chat',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    messageCount: 0,
  });
  assistantMock.deleteConversation.mockResolvedValue(undefined);
  assistantMock.cancelActiveRun.mockResolvedValue({
    conversationId: 'conv-1',
    runId: 'run-1',
    runStatus: 'CANCELLED',
    live: false,
    agents: [],
  });
  assistantMock.sendMessage.mockResolvedValue({
    runId: 'run-1',
    conversationId: 'conv-1',
  } as unknown as AssistantResponse);
  assistantMock.uploadReportAndMessage.mockResolvedValue({
    runId: 'run-1',
    conversationId: 'conv-1',
  } as unknown as AssistantResponse);
}

async function renderPage() {
  render(<MultiAgentAssistantPage />);
  await screen.findByLabelText(/Message MediBridge Health Assistant/i);
  await waitFor(() => {
    expect(assistantMock.listMessages).toHaveBeenCalledWith('conv-1');
  });
  await waitFor(() => {
    expect(voiceMock.options).not.toBeNull();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  voiceMock.options = null;
  voiceMock.result = createFakeVoiceResult();
  setupDefaultMocks();
});

describe('MultiAgentAssistantPage voice integration', () => {
  it('routes voice messages through the existing sendMessage pipeline with locale without fabricating AI consent or rendering Allow AI controls', async () => {
    await renderPage();

    // No visible Allow AI control anywhere in the chat or voice interface.
    expect(screen.queryByRole('checkbox', { name: /Allow AI/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Allow AI/i)).not.toBeInTheDocument();

    let outcome: Awaited<ReturnType<UseVoiceConversationOptions['onSubmitMessage']>> | undefined;
    await act(async () => {
      outcome = await voiceMock.options!.onSubmitMessage('मुझे बुखार है', 'hi-IN');
    });

    expect(outcome?.ok).toBe(true);
    expect(assistantMock.sendMessage).toHaveBeenCalledTimes(1);
    const [conversationId, payload, signal] = assistantMock.sendMessage.mock.calls[0];
    expect(conversationId).toBe('conv-1');
    // Must truthfully send aiConsentGranted: false when no consent has been granted — never bypass.
    expect(payload).toMatchObject({
      message: 'मुझे बुखार है',
      aiConsentGranted: false,
      locale: 'hi-IN',
    });
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it('prevents duplicate voice submissions and maps voice cancellation to the existing cancel endpoint', async () => {
    const pending = deferred<AssistantResponse>();
    assistantMock.sendMessage.mockReturnValue(pending.promise);
    await renderPage();

    let firstOutcome!: Promise<Awaited<ReturnType<UseVoiceConversationOptions['onSubmitMessage']>>>;
    await act(async () => {
      firstOutcome = voiceMock.options!.onSubmitMessage('I have fever', 'en-IN');
      await Promise.resolve();
    });

    expect(assistantMock.sendMessage).toHaveBeenCalledTimes(1);
    const signal = assistantMock.sendMessage.mock.calls[0][2] as AbortSignal;
    expect(signal.aborted).toBe(false);

    // A second voice submission while the first is in flight is rejected without a second request.
    const second = await voiceMock.options!.onSubmitMessage('I have fever', 'en-IN');
    expect(second.ok).toBe(false);
    expect(second.errorMessage).toMatch(/still being processed/i);
    expect(assistantMock.sendMessage).toHaveBeenCalledTimes(1);

    // Voice cancellation calls the existing cancel API and aborts the active request.
    await act(async () => {
      await voiceMock.options!.onCancelActiveRun?.();
    });
    expect(assistantMock.cancelActiveRun).toHaveBeenCalledWith('conv-1');
    expect(signal.aborted).toBe(true);

    await act(async () => {
      pending.reject(Object.assign(new Error('cancelled'), { status: 499 }));
      await firstOutcome;
    });
    const outcome = await firstOutcome;
    expect(outcome).toMatchObject({ ok: false, aborted: true });
    expect(screen.getByRole('alert')).toHaveTextContent(/cancelled/i);
  });

  it('keeps voice inline inside the chat with no overlay/orb, allows typing at any time, and ends voice on typed send or New Chat', async () => {
    const user = userEvent.setup();
    const activeVoice = createFakeVoiceResult();
    activeVoice.state = {
      ...createInitialVoiceSessionState({ handsFree: true, requireReviewOnLowConfidence: false }),
      sessionActive: true,
      status: 'LISTENING',
    };
    activeVoice.isMicrophoneLive = true;
    voiceMock.result = activeVoice;

    await renderPage();

    expect(voiceMock.options?.continuousConversation).toBe(true);
    expect(voiceMock.options?.audioLevelEnabled).toBe(true);

    // Inline voice bar renders inside the composer — never a modal, overlay, panel, or orb.
    expect(screen.getByTestId('inline-voice-bar')).toBeInTheDocument();
    expect(screen.queryByTestId('advanced-voice-overlay')).not.toBeInTheDocument();
    expect(screen.queryByTestId('voice-assistant-panel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('advanced-voice-orb')).not.toBeInTheDocument();

    // Typing and sending a message while voice is active ends voice cleanly and sends through the same chat.
    const textarea = screen.getByLabelText(/Message MediBridge Health Assistant/i);
    await user.type(textarea, 'I prefer typing this detail{Enter}');
    await waitFor(() => {
      expect(assistantMock.sendMessage).toHaveBeenCalledTimes(1);
    });
    expect(activeVoice.endSession).toHaveBeenCalled();
    expect(assistantMock.sendMessage.mock.calls[0][1]).toMatchObject({
      message: 'I prefer typing this detail',
    });

    // Starting New Chat also ends voice cleanly.
    await user.click(screen.getByRole('button', { name: /New Chat/i }));
    await waitFor(() => {
      expect(assistantMock.createConversation).toHaveBeenCalledWith('New health chat');
    });
    expect(vi.mocked(activeVoice.endSession).mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('starts voice listening immediately from the existing composer mic button', async () => {
    const user = userEvent.setup();
    await renderPage();

    expect(screen.queryByTestId('inline-voice-bar')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Start voice mode/i }));
    expect(voiceMock.result!.startSession).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('advanced-voice-overlay')).not.toBeInTheDocument();
    expect(screen.queryByTestId('voice-assistant-panel')).not.toBeInTheDocument();
  });
});
