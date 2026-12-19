import { apiRequest } from './client';
import type {
  AssistantConversation,
  AssistantMessage,
  AssistantResponse,
  AssistantSendMessageRequest,
  AssistantStatus,
} from '@/types/ai';

/**
 * Patient-scoped multi-agent assistant API.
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
};
