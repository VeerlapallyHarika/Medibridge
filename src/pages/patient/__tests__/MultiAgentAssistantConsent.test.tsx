import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssistantMessage } from '@/types/ai';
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

vi.mock('@/services/api/assistantService', () => ({ assistantService: assistantMock }));

vi.mock('@/components/layout/PortalNavContext', () => ({
  usePortalNavigation: () => ({ openNavigation: vi.fn() }),
}));

function setupMocks(messages: AssistantMessage[]) {
  assistantMock.getStatus.mockResolvedValue({
    enabled: true,
    featureMessage: '',
    emergencyScreeningDisclosure: 'Emergency screening runs locally first.',
    aiConsentDisclosure:
      'Non-emergency AI processing sends only your request and de-identified clinical context.',
    retentionPolicy: 'Stored for 90 days.',
  });
  assistantMock.listConversations.mockResolvedValue([
    {
      id: 'conv-1',
      title: 'Consent test chat',
      status: 'ACTIVE',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ]);
  assistantMock.listMessages.mockResolvedValue(messages);
  assistantMock.listConversationReports.mockResolvedValue([]);
  assistantMock.getConversationWorkflow.mockResolvedValue({
    conversationId: 'conv-1',
    available: false,
    live: false,
    detailsUnavailable: false,
    emergencyEscalation: false,
    routingReasons: [],
    agents: [],
  });
  assistantMock.getRunWorkflow.mockResolvedValue({
    conversationId: 'conv-1',
    available: true,
    live: false,
    detailsUnavailable: false,
    emergencyEscalation: false,
    routingReasons: [],
    agents: [],
  });
  assistantMock.streamConversationWorkflow.mockReturnValue(() => undefined);
  assistantMock.sendMessage.mockResolvedValue({
    conversationId: 'conv-1',
    runId: 'run-consented',
    runStatus: 'COMPLETED',
  });
}

async function renderConsentConversation() {
  const messages: AssistantMessage[] = [
    {
      id: 'u-1',
      role: 'USER',
      content: 'What clinical evidence supports metformin for type 2 diabetes?',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'a-1',
      role: 'ASSISTANT',
      content: 'Explicit AI consent is needed before sending this message for AI processing.',
      createdAt: '2026-01-01T00:00:01.000Z',
      structuredOutput: {
        responseType: 'CONSENT_REQUIRED',
        summary: 'Explicit AI consent is needed before sending this message for AI processing.',
        aiUsed: false,
      },
    },
  ];
  setupMocks(messages);
  render(<MultiAgentAssistantPage />);
  await screen.findByTestId('ai-consent-prompt');
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe('MultiAgentAssistantPage explicit AI consent flow', () => {
  it('starts unchecked, discloses limitations, and disables send until explicitly checked', async () => {
    const user = userEvent.setup();
    await renderConsentConversation();

    const prompt = screen.getByTestId('ai-consent-prompt');
    expect(prompt).toHaveTextContent(/optional/i);
    expect(prompt).toHaveTextContent(/cannot guarantee complete anonymization/i);
    expect(prompt).toHaveTextContent(/local emergency screening/i);

    const checkbox = screen.getByRole('checkbox', {
      name: /Confirm AI processing consent for this request only/i,
    });
    const sendBtn = screen.getByRole('button', { name: /Send with AI consent/i });

    // Must never be preselected and button starts disabled.
    expect(checkbox).not.toBeChecked();
    expect(sendBtn).toBeDisabled();

    // Granting consent explicitly sends aiConsentGranted: true for that single request ONLY.
    await user.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(sendBtn).toBeEnabled();

    await user.click(sendBtn);
    await waitFor(() => {
      expect(assistantMock.sendMessage).toHaveBeenCalledTimes(1);
    });
    expect(assistantMock.sendMessage).toHaveBeenCalledWith(
      'conv-1',
      expect.objectContaining({
        message: 'What clinical evidence supports metformin for type 2 diabetes?',
        aiConsentGranted: true,
      }),
      expect.any(AbortSignal),
    );

    // Must never persist consent in browser storage.
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    // Subsequent typed messages must NOT inherit prior consent.
    const composer = screen.getByLabelText(/Message MediBridge Health Assistant/i);
    await user.type(composer, 'Follow up question about diet{Enter}');
    await waitFor(() => {
      expect(assistantMock.sendMessage).toHaveBeenCalledTimes(2);
    });
    expect(assistantMock.sendMessage.mock.calls[1][1]).toMatchObject({
      message: 'Follow up question about diet',
      aiConsentGranted: false,
    });
  });

  it('handles declined consent cleanly without calling the backend AI endpoint', async () => {
    const user = userEvent.setup();
    await renderConsentConversation();

    await user.click(screen.getByRole('button', { name: /Continue without AI/i }));
    expect(screen.getByTestId('ai-consent-declined-note')).toHaveTextContent(
      /No external AI service was called/i,
    );
    expect(assistantMock.sendMessage).not.toHaveBeenCalled();
  });

  it('never renders a consent prompt on emergency escalation messages', async () => {
    setupMocks([
      {
        id: 'u-emg',
        role: 'USER',
        content: 'Severe chest pressure and difficulty breathing',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'a-emg',
        role: 'ASSISTANT',
        content: 'Seek immediate emergency evaluation.',
        createdAt: '2026-01-01T00:00:01.000Z',
        structuredOutput: {
          responseType: 'EMERGENCY_ESCALATION',
          urgencyLevel: 'EMERGENCY',
          emergencyAlertTriggered: true,
          emergencyGuidance: 'Call emergency services immediately.',
          summary: 'Possible emergency symptoms detected.',
        },
      },
    ]);
    render(<MultiAgentAssistantPage />);
    await screen.findByText('Emergency Safety Notice');
    expect(screen.queryByTestId('ai-consent-prompt')).not.toBeInTheDocument();
  });

  it('preserves and resends the exact original symptomContext when Send with AI consent is clicked', async () => {
    const user = userEvent.setup();
    const originalSymptomContext = {
      primarySymptoms: 'Mild headache since morning',
      duration: 'since this morning',
      severity: 'MILD',
      age: 34,
      biologicalSex: 'Female',
      redFlagChecklist: {
        chestPainOrPressure: false,
        difficultyBreathing: false,
        suddenWeaknessOrNumbness: false,
        severeBleeding: false,
        lossOfConsciousness: false,
        suicidalOrSelfHarmThoughts: false,
      },
    };

    setupMocks([
      {
        id: 'u-sym-1',
        role: 'USER',
        content: 'I have had a mild headache since this morning. What general steps can I take to feel better?',
        createdAt: '2026-01-01T00:00:00.000Z',
        structuredOutput: {
          reportId: 'rep-123',
          symptomContext: originalSymptomContext,
        },
      },
      {
        id: 'a-sym-1',
        role: 'ASSISTANT',
        content: 'Your required symptom details are complete, but AI-assisted symptom assessment needs your explicit consent.',
        createdAt: '2026-01-01T00:00:01.000Z',
        structuredOutput: {
          responseType: 'CONSENT_REQUIRED',
          summary: 'Your required symptom details are complete, but AI-assisted symptom assessment needs your explicit consent.',
          aiUsed: false,
        },
      },
    ]);

    render(<MultiAgentAssistantPage />);
    await screen.findByTestId('ai-consent-prompt');

    await user.click(
      screen.getByRole('checkbox', { name: /Confirm AI processing consent for this request only/i }),
    );
    await user.click(screen.getByRole('button', { name: /Send with AI consent/i }));

    await waitFor(() => {
      expect(assistantMock.sendMessage).toHaveBeenCalledTimes(1);
    });
    expect(assistantMock.sendMessage).toHaveBeenCalledWith(
      'conv-1',
      expect.objectContaining({
        message: 'I have had a mild headache since this morning. What general steps can I take to feel better?',
        aiConsentGranted: true,
        reportId: 'rep-123',
        symptomContext: originalSymptomContext,
      }),
      expect.any(AbortSignal),
    );

    // Subsequent message without symptom details must NOT inherit consent or prior symptomContext.
    const composer = screen.getByLabelText(/Message MediBridge Health Assistant/i);
    await user.type(composer, 'Thank you, what about drinking water?{Enter}');
    await waitFor(() => {
      expect(assistantMock.sendMessage).toHaveBeenCalledTimes(2);
    });
    const followUpPayload = assistantMock.sendMessage.mock.calls[1][1];
    expect(followUpPayload.aiConsentGranted).toBe(false);
    expect(followUpPayload.symptomContext).toBeUndefined();
  });

  it('does not fabricate symptomContext when resending a message that had none', async () => {
    const user = userEvent.setup();
    await renderConsentConversation();

    await user.click(
      screen.getByRole('checkbox', { name: /Confirm AI processing consent for this request only/i }),
    );
    await user.click(screen.getByRole('button', { name: /Send with AI consent/i }));

    await waitFor(() => {
      expect(assistantMock.sendMessage).toHaveBeenCalledTimes(1);
    });
    expect(assistantMock.sendMessage.mock.calls[0][1].symptomContext).toBeUndefined();
  });

  it('preserves symptomContext on user-initiated retry after a failed consented resend', async () => {
    const user = userEvent.setup();
    const originalSymptomContext = {
      primarySymptoms: 'Mild headache',
      duration: '4 hours',
      severity: 'MILD',
      age: 29,
      redFlagChecklist: {
        chestPainOrPressure: false,
        difficultyBreathing: false,
        suddenWeaknessOrNumbness: false,
        severeBleeding: false,
        lossOfConsciousness: false,
        suicidalOrSelfHarmThoughts: false,
      },
    };
    setupMocks([
      {
        id: 'u-retry',
        role: 'USER',
        content: 'I have a mild headache for 4 hours.',
        createdAt: '2026-01-01T00:00:00.000Z',
        structuredOutput: {
          symptomContext: originalSymptomContext,
        },
      },
      {
        id: 'a-retry',
        role: 'ASSISTANT',
        content: 'Explicit AI consent required.',
        createdAt: '2026-01-01T00:00:01.000Z',
        structuredOutput: {
          responseType: 'CONSENT_REQUIRED',
          summary: 'Explicit AI consent required.',
          aiUsed: false,
        },
      },
    ]);
    assistantMock.sendMessage
      .mockRejectedValueOnce({
        status: 504,
        code: 'TIMEOUT',
        message: 'Timed out',
        isServiceUnavailable: true,
      })
      .mockResolvedValueOnce({
        conversationId: 'conv-1',
        runId: 'run-after-retry',
        runStatus: 'COMPLETED',
      });

    render(<MultiAgentAssistantPage />);
    await screen.findByTestId('ai-consent-prompt');

    await user.click(
      screen.getByRole('checkbox', { name: /Confirm AI processing consent for this request only/i }),
    );
    await user.click(screen.getByRole('button', { name: /Send with AI consent/i }));
    await screen.findByRole('alert');

    await user.click(screen.getByRole('button', { name: /Try again/i }));
    await waitFor(() => {
      expect(assistantMock.sendMessage).toHaveBeenCalledTimes(2);
    });
    expect(assistantMock.sendMessage.mock.calls[1][1]).toMatchObject({
      message: 'I have a mild headache for 4 hours.',
      aiConsentGranted: true,
      symptomContext: originalSymptomContext,
    });
  });

  it('keeps distinct symptomContext values isolated per message', async () => {
    const user = userEvent.setup();
    const ctxA = {
      primarySymptoms: 'Mild headache',
      duration: '1 day',
      severity: 'MILD',
      age: 30,
      redFlagChecklist: {
        chestPainOrPressure: false,
        difficultyBreathing: false,
        suddenWeaknessOrNumbness: false,
        severeBleeding: false,
        lossOfConsciousness: false,
        suicidalOrSelfHarmThoughts: false,
      },
    };
    const ctxB = {
      primarySymptoms: 'Moderate sore throat',
      duration: '3 days',
      severity: 'MODERATE',
      age: 30,
      redFlagChecklist: {
        chestPainOrPressure: false,
        difficultyBreathing: false,
        suddenWeaknessOrNumbness: false,
        severeBleeding: false,
        lossOfConsciousness: false,
        suicidalOrSelfHarmThoughts: false,
      },
    };
    setupMocks([
      {
        id: 'u-a',
        role: 'USER',
        content: 'Message A headache',
        createdAt: '2026-01-01T00:00:00.000Z',
        structuredOutput: { symptomContext: ctxA },
      },
      {
        id: 'a-a',
        role: 'ASSISTANT',
        content: 'Consent needed A',
        createdAt: '2026-01-01T00:00:01.000Z',
        structuredOutput: { responseType: 'CONSENT_REQUIRED', summary: 'Consent needed A', aiUsed: false },
      },
      {
        id: 'u-b',
        role: 'USER',
        content: 'Message B throat',
        createdAt: '2026-01-01T00:00:02.000Z',
        structuredOutput: { symptomContext: ctxB },
      },
      {
        id: 'a-b',
        role: 'ASSISTANT',
        content: 'Consent needed B',
        createdAt: '2026-01-01T00:00:03.000Z',
        structuredOutput: { responseType: 'CONSENT_REQUIRED', summary: 'Consent needed B', aiUsed: false },
      },
    ]);

    render(<MultiAgentAssistantPage />);
    const checkboxes = await screen.findAllByRole('checkbox', {
      name: /Confirm AI processing consent for this request only/i,
    });
    const sendButtons = screen.getAllByRole('button', { name: /Send with AI consent/i });

    await user.click(checkboxes[0]);
    await user.click(sendButtons[0]);
    await waitFor(() => {
      expect(assistantMock.sendMessage).toHaveBeenCalledTimes(1);
    });
    expect(assistantMock.sendMessage.mock.calls[0][1]).toMatchObject({
      message: 'Message A headache',
      aiConsentGranted: true,
      symptomContext: ctxA,
    });
  });
});
