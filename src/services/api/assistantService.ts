import { apiRequest, uploadMultipart } from './client';
import type {
  AssistantConversation,
  AssistantConversationReport,
  AssistantMessage,
  AssistantResponse,
  AssistantSendMessageRequest,
  AssistantStatus,
} from '@/types/ai';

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

  sendMessage(
    conversationId: string,
    payload: AssistantSendMessageRequest,
  ): Promise<AssistantResponse> {
    return apiRequest<AssistantResponse>(
      `/patient/assistant/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: 'POST',
        body: payload,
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
    );
  },
};
