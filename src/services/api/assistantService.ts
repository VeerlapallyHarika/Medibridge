import { env } from '@/config/env';
import { apiRequest, getStoredToken, uploadMultipart } from './client';
import type {
  AssistantConversation,
  AssistantConversationReport,
  AssistantMessage,
  AssistantResponse,
  AssistantSendMessageRequest,
  AssistantStatus,
  WorkflowSnapshot,
} from '@/types/ai';

export const ASSISTANT_REQUEST_TIMEOUT_MS = env.assistantRequestTimeoutMs;

export interface WorkflowStreamHandlers {
  onSnapshot: (snapshot: WorkflowSnapshot) => void;
  onError?: (error: unknown) => void;
  onClose?: () => void;
}

/**
 * Patient-scoped unified Health Assistant API.
 *
 * Identity is always derived from the authenticated session; no patient identifier is sent from
 * the client. AI consent is explicit per request and is never stored as a blanket preference.
 */
export const assistantService = {
  getStatus(): Promise<AssistantStatus> {
    return apiRequest<AssistantStatus>('/patient/assistant/status');
  },

  listConversations(): Promise<AssistantConversation[]> {
    return apiRequest<AssistantConversation[]>('/patient/assistant/conversations');
  },

  createConversation(title?: string): Promise<AssistantConversation> {
    return apiRequest<AssistantConversation>('/patient/assistant/conversations', {
      method: 'POST',
      body: { title },
    });
  },

  deleteConversation(conversationId: string): Promise<void> {
    return apiRequest<void>(
      `/patient/assistant/conversations/${encodeURIComponent(conversationId)}`,
      { method: 'DELETE' },
    );
  },

  listMessages(conversationId: string): Promise<AssistantMessage[]> {
    return apiRequest<AssistantMessage[]>(
      `/patient/assistant/conversations/${encodeURIComponent(conversationId)}/messages`,
    );
  },

  listConversationReports(conversationId: string): Promise<AssistantConversationReport[]> {
    return apiRequest<AssistantConversationReport[]>(
      `/patient/assistant/conversations/${encodeURIComponent(conversationId)}/reports`,
    );
  },

  getRunWorkflow(runId: string): Promise<WorkflowSnapshot> {
    return apiRequest<WorkflowSnapshot>(
      `/patient/assistant/runs/${encodeURIComponent(runId)}/workflow`,
    );
  },

  getConversationWorkflow(conversationId: string): Promise<WorkflowSnapshot> {
    return apiRequest<WorkflowSnapshot>(
      `/patient/assistant/conversations/${encodeURIComponent(conversationId)}/workflow`,
    );
  },

  cancelActiveRun(conversationId: string): Promise<WorkflowSnapshot> {
    return apiRequest<WorkflowSnapshot>(
      `/patient/assistant/conversations/${encodeURIComponent(conversationId)}/runs/cancel`,
      { method: 'POST' },
    );
  },

  cancelRun(runId: string): Promise<WorkflowSnapshot> {
    return apiRequest<WorkflowSnapshot>(
      `/patient/assistant/runs/${encodeURIComponent(runId)}/cancel`,
      { method: 'POST' },
    );
  },

  /**
   * Opens an authenticated Server-Sent Events stream for live backend workflow updates.
   * Returns a cleanup function that aborts the stream.
   */
  streamConversationWorkflow(
    conversationId: string,
    handlers: WorkflowStreamHandlers,
  ): () => void {
    const controller = new AbortController();
    const url = `${env.apiBaseUrl}/patient/assistant/conversations/${encodeURIComponent(conversationId)}/workflow/stream`;

    void (async () => {
      try {
        const token = getStoredToken();
        const headers: Record<string, string> = {
          Accept: 'text/event-stream',
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }

        const response = await fetch(url, {
          method: 'GET',
          headers,
          signal: controller.signal,
          cache: 'no-store',
        });

        if (!response.ok || !response.body) {
          throw new Error(`Workflow stream failed with status ${response.status}`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

          let boundaryIndex = buffer.indexOf('\n\n');
          while (boundaryIndex !== -1) {
            const rawEvent = buffer.slice(0, boundaryIndex);
            buffer = buffer.slice(boundaryIndex + 2);
            const dataLines: string[] = [];
            for (const line of rawEvent.split('\n')) {
              if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trimStart());
              }
            }
            if (dataLines.length > 0) {
              const payload = dataLines.join('\n').trim();
              if (payload) {
                try {
                  const snapshot = JSON.parse(payload) as WorkflowSnapshot;
                  handlers.onSnapshot(snapshot);
                } catch {
                  // Ignore non-JSON keepalive comments or malformed chunks
                }
              }
            }
            boundaryIndex = buffer.indexOf('\n\n');
          }
        }

        if (!controller.signal.aborted) {
          handlers.onClose?.();
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          handlers.onError?.(err);
        }
      }
    })();

    return () => {
      controller.abort();
    };
  },

  sendMessage(
    conversationId: string,
    payload: AssistantSendMessageRequest,
    signal?: AbortSignal,
  ): Promise<AssistantResponse> {
    return apiRequest<AssistantResponse>(
      `/patient/assistant/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: 'POST',
        body: payload,
        signal,
        timeoutMs: ASSISTANT_REQUEST_TIMEOUT_MS,
      },
    );
  },

  uploadReportAndMessage(
    conversationId: string,
    params: {
      file: File;
      message?: string;
      reportType?: string;
      aiConsentGranted: boolean;
      locale?: string;
    },
    onProgress?: (percent: number) => void,
    signal?: AbortSignal,
  ): Promise<AssistantResponse> {
    const formData = new FormData();
    formData.append('file', params.file);
    if (params.reportType) {
      formData.append('reportType', params.reportType);
    }
    if (params.message && params.message.trim().length > 0) {
      formData.append('message', params.message.trim());
    }
    formData.append('aiConsentGranted', String(Boolean(params.aiConsentGranted)));
    if (params.locale) {
      formData.append('locale', params.locale);
    }
    return uploadMultipart<AssistantResponse>(
      `/patient/assistant/conversations/${encodeURIComponent(conversationId)}/reports`,
      formData,
      onProgress,
      signal,
      ASSISTANT_REQUEST_TIMEOUT_MS,
    );
  },
};
