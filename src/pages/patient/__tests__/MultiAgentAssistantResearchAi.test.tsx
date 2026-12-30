import { render, screen, waitFor, within } from '@testing-library/react';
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

function setupMocks(messages: AssistantMessage[] = []) {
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
      title: 'Research chat',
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
    runId: 'run-2',
    runStatus: 'COMPLETED',
  });
}

async function renderWithMessages(messages: AssistantMessage[]) {
  setupMocks(messages);
  render(<MultiAgentAssistantPage />);
  await screen.findByLabelText(/Message MediBridge Health Assistant/i);
  await waitFor(() => {
    expect(assistantMock.listMessages).toHaveBeenCalledWith('conv-1');
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('MultiAgentAssistantPage Research AI integration', () => {
  it('renders research AI answer, deduplicated citations, safe links, and honest provenance', async () => {
    await renderWithMessages([
      {
        id: 'msg-1',
        role: 'ASSISTANT',
        content: 'Standard assistant summary.',
        createdAt: '2026-01-01T00:01:00.000Z',
        structuredOutput: {
          responseType: 'GENERAL_GUIDANCE',
          summary: 'Standard assistant summary.',
          aiUsed: true,
          researchAiUsed: true,
          researchAiStatus: 'SUCCEEDED',
          researchAiAnswer: 'Synthesized biomedical evidence summary for review.',
          retrievalStatus: 'PARTIAL_SUCCESS',
          externalEvidenceStatus: 'AVAILABLE',
          iterationsCompleted: 2,
          duplicateCount: 1,
          stoppingReason: 'MAX_ITERATIONS_REACHED',
          researchDisclaimer: 'Research output is informational only and not clinical advice.',
          disclaimer: 'Consult a licensed clinician.',
          sourceStatuses: [
            {
              source: 'pubmed',
              status: 'SUCCEEDED',
              retrievedCount: 3,
              addedCount: 2,
              errorCode: null,
              errorMessage: 'INTERNAL_SECRET_TRACE_SHOULD_NOT_APPEAR',
            },
            {
              source: 'web_search',
              status: 'FAILED',
              retrievedCount: 0,
              addedCount: 0,
              errorCode: 'RATE_LIMITED',
              errorMessage: 'raw provider stack trace',
            },
          ],
          evidence: [
            {
              evidence_id: 'pm-1',
              authors: ['Alice Smith', 'Bob Jones'],
            },
          ],
          citations: [
            {
              evidenceId: 'pm-1',
              sourceType: 'pubmed',
              sourceName: 'PubMed',
              title: 'Metformin Trial in Type 2 Diabetes',
              pmid: '12345678',
              doi: '10.1000/j.diab.2024.01',
              url: 'https://pubmed.ncbi.nlm.nih.gov/12345678/',
              journal: 'Diabetes Care',
              publicationDate: '2024-03-15',
              peerReviewed: null,
              clinicallyValidated: false,
            },
            // Duplicate by PMID — must be deduplicated
            {
              evidenceId: 'pm-dup',
              sourceType: 'pubmed',
              sourceName: 'PubMed',
              title: 'Metformin Trial in Type 2 Diabetes (duplicate)',
              pmid: '12345678',
              url: 'https://pubmed.ncbi.nlm.nih.gov/12345678/',
            },
            {
              evidenceId: 'q-1',
              sourceType: 'qdrant',
              sourceName: 'Qdrant',
              title: 'Local Endocrine Guideline',
              documentName: 'endocrine-guide.pdf',
              pageNumber: 4,
              url: 'javascript:alert(1)',
              peerReviewed: true,
              clinicallyValidated: true,
            },
            {
              evidenceId: 'w-1',
              sourceType: 'web_search',
              sourceName: 'Web Search',
              title: 'Diabetes Overview Web Page',
              url: 'https://example.org/diabetes-overview',
              peerReviewed: null,
              clinicallyValidated: true, // Web evidence must never display as clinically validated
            },
            // Malformed entries should be safely ignored
            null as unknown as Record<string, unknown>,
            {} as Record<string, unknown>,
          ],
          knowledgeSources: [
            // Already represented in citations — must not duplicate
            {
              name: 'Metformin Trial in Type 2 Diabetes',
              url: 'https://pubmed.ncbi.nlm.nih.gov/12345678/',
              publisher: 'PubMed / NCBI',
            },
            // Unique legacy knowledge source — must stay visible
            {
              name: 'CDC Diabetes Basics',
              url: 'https://www.cdc.gov/diabetes/',
              publisher: 'CDC',
            },
            // Unsafe URL — must be stripped
            {
              name: 'Unsafe Link',
              url: 'http://insecure.example/test',
              publisher: 'Unknown',
            },
          ],
        },
      },
    ]);

    expect(screen.getByText('Standard assistant summary.')).toBeInTheDocument();
    expect(screen.getByTestId('research-ai-answer')).toHaveTextContent(
      'Synthesized biomedical evidence summary for review.',
    );

    const citationsSection = screen.getByTestId('research-citations-section');
    expect(within(citationsSection).getByText('Research citations (3)')).toBeInTheDocument();
    expect(
      within(citationsSection).queryByText(/duplicate/i),
    ).not.toBeInTheDocument();

    // PubMed provenance: peerReviewed=null and clinicallyValidated=false must NOT imply either badge.
    const pubmedCard = within(citationsSection).getByTestId('research-citation-pubmed');
    expect(pubmedCard).toHaveTextContent('PubMed / NCBI');
    expect(pubmedCard).toHaveTextContent('Alice Smith, Bob Jones · Diabetes Care · 2024');
    expect(within(pubmedCard).queryByText('Peer-reviewed')).not.toBeInTheDocument();
    expect(within(pubmedCard).queryByText('Clinically validated')).not.toBeInTheDocument();
    expect(within(pubmedCard).getByRole('link', { name: /PMID: 12345678/i })).toHaveAttribute(
      'href',
      'https://pubmed.ncbi.nlm.nih.gov/12345678/',
    );
    expect(within(pubmedCard).getByRole('link', { name: /DOI: 10\.1000\/j\.diab\.2024\.01/i })).toHaveAttribute(
      'href',
      'https://doi.org/10.1000/j.diab.2024.01',
    );

    // Local corpus: javascript: URL stripped; explicit peerReviewed/clinicallyValidated shown.
    const qdrantCard = within(citationsSection).getByTestId('research-citation-qdrant');
    expect(qdrantCard).toHaveTextContent('MediBridge Local Corpus');
    expect(qdrantCard).toHaveTextContent('endocrine-guide.pdf · p. 4');
    expect(within(qdrantCard).getByText('Peer-reviewed')).toBeInTheDocument();
    expect(within(qdrantCard).getByText('Clinically validated')).toBeInTheDocument();
    expect(within(qdrantCard).queryByRole('link')).not.toBeInTheDocument();

    // Web search: clearly marked unverified and never clinically validated.
    const webCard = within(citationsSection).getByTestId('research-citation-web_search');
    expect(webCard).toHaveTextContent('Web Search (Unverified)');
    expect(webCard).toHaveTextContent('Unverified web evidence');
    expect(within(webCard).queryByText('Clinically validated')).not.toBeInTheDocument();
    expect(within(webCard).getByRole('link', { name: /Open web source/i })).toHaveAttribute(
      'href',
      'https://example.org/diabetes-overview',
    );

    // Knowledge sources deduplication: keeps CDC, drops duplicate PubMed URL and insecure http URL.
    expect(screen.getByRole('link', { name: /CDC Diabetes Basics/i })).toHaveAttribute(
      'href',
      'https://www.cdc.gov/diabetes/',
    );
    expect(screen.queryByRole('link', { name: /Unsafe Link/i })).not.toBeInTheDocument();

    // Retrieval details must NOT leak raw errorMessage strings.
    const details = screen.getByTestId('research-retrieval-details');
    expect(details).toHaveTextContent('Partial Success');
    expect(details).toHaveTextContent('Rate Limited');
    expect(details).not.toHaveTextContent('INTERNAL_SECRET_TRACE_SHOULD_NOT_APPEAR');
    expect(details).not.toHaveTextContent('raw provider stack trace');

    // Separate research disclaimer shown.
    expect(screen.getByTestId('research-disclaimer')).toHaveTextContent(
      'Research output is informational only and not clinical advice.',
    );
  });

  it('preserves normal assistant answer and limitations when Research AI is unavailable', async () => {
    await renderWithMessages([
      {
        id: 'msg-fallback',
        role: 'ASSISTANT',
        content: 'Normal clinical guidance response.',
        createdAt: '2026-01-01T00:01:00.000Z',
        structuredOutput: {
          responseType: 'GENERAL_GUIDANCE',
          summary: 'Normal clinical guidance response.',
          researchAiUsed: false,
          researchAiStatus: 'UNAVAILABLE',
          limitations: ['Supplemental biomedical research retrieval was temporarily unavailable.'],
          disclaimer: 'General educational information only.',
        },
      },
    ]);

    expect(screen.getByText('Normal clinical guidance response.')).toBeInTheDocument();
    expect(screen.getByTestId('research-ai-fallback-note')).toHaveTextContent(
      /temporarily unavailable/i,
    );
    expect(
      screen.getByText('Supplemental biomedical research retrieval was temporarily unavailable.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('research-citations-section')).not.toBeInTheDocument();
  });

  it('handles older backend response shapes with missing or null optional fields safely', async () => {
    await renderWithMessages([
      {
        id: 'msg-legacy',
        role: 'ASSISTANT',
        content: 'Legacy response text.',
        createdAt: '2026-01-01T00:01:00.000Z',
        structuredOutput: null,
      },
    ]);

    expect(screen.getByText('Legacy response text.')).toBeInTheDocument();
    expect(screen.queryByTestId('research-citations-section')).not.toBeInTheDocument();
    expect(screen.queryByTestId('research-ai-answer')).not.toBeInTheDocument();
  });

  it('preserves emergency escalation UI unchanged', async () => {
    await renderWithMessages([
      {
        id: 'msg-emg',
        role: 'ASSISTANT',
        content: 'Call emergency services immediately.',
        createdAt: '2026-01-01T00:01:00.000Z',
        structuredOutput: {
          responseType: 'EMERGENCY_ESCALATION',
          urgencyLevel: 'EMERGENCY',
          emergencyAlertTriggered: true,
          emergencyGuidance: 'Seek immediate emergency evaluation for chest pain.',
          summary: 'Possible emergency symptoms detected.',
        },
      },
    ]);

    expect(screen.getByText('Emergency Safety Notice')).toBeInTheDocument();
    expect(screen.getByText('Immediate emergency evaluation recommended')).toBeInTheDocument();
    expect(
      screen.getByText('Seek immediate emergency evaluation for chest pain.'),
    ).toBeInTheDocument();
  });

  it('shows sanitized timeout error with user-initiated retry and no automatic retry', async () => {
    const user = userEvent.setup();
    assistantMock.sendMessage
      .mockRejectedValueOnce({
        status: 504,
        code: 'TIMEOUT',
        message: 'Raw proxy timeout details 127.0.0.1:8090',
        isServiceUnavailable: true,
      })
      .mockResolvedValueOnce({
        conversationId: 'conv-1',
        runId: 'run-retry',
        runStatus: 'COMPLETED',
      });

    await renderWithMessages([]);
    const textarea = screen.getByLabelText(/Message MediBridge Health Assistant/i);
    await user.type(textarea, 'Summarize diabetes management options{Enter}');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/timed out/i);
    expect(alert).not.toHaveTextContent('8090');
    expect(assistantMock.sendMessage).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Try again/i }));
    await waitFor(() => {
      expect(assistantMock.sendMessage).toHaveBeenCalledTimes(2);
    });
  });
});
