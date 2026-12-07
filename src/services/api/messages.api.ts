import type {
  Message,
  MessageReactionSummary,
  PaginationMeta,
  SendMessageInput,
} from '@/types/chat';
import { apiRequest } from './client';

type ListMessagesResponse = {
  success: boolean;
  data: Message[];
  pagination: PaginationMeta;
};

type DataResponse<T> = {
  success: boolean;
  data: T;
};

export async function getMessages(
  conversationId: string,
  params: { page?: number; limit?: number } = {}
): Promise<{ items: Message[]; pagination: PaginationMeta }> {
  const response = await apiRequest<ListMessagesResponse>(
    `/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'GET',
      query: {
        page: params.page ?? 1,
        limit: params.limit ?? 50,
      },
    }
  );
  return {
    items: response.data,
    pagination: response.pagination,
  };
}

export async function sendMessage(
  conversationId: string,
  input: SendMessageInput
): Promise<Message> {
  const response = await apiRequest<DataResponse<Message>>(
    `/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      body: input,
    }
  );
  return response.data;
}

export async function markConversationRead(
  conversationId: string
): Promise<{ conversationId: string; updatedMessageIds: string[] }> {
  const response = await apiRequest<
    DataResponse<{ conversationId: string; updatedMessageIds: string[] }>
  >(`/conversations/${encodeURIComponent(conversationId)}/read`, {
    method: 'PATCH',
  });
  return response.data;
}

export async function editMessage(
  messageId: string,
  content: string
): Promise<Message> {
  const response = await apiRequest<DataResponse<Message>>(
    `/messages/${encodeURIComponent(messageId)}`,
    {
      method: 'PATCH',
      body: { content },
    }
  );
  return response.data;
}

export async function deleteMessage(messageId: string): Promise<Message> {
  const response = await apiRequest<DataResponse<Message>>(
    `/messages/${encodeURIComponent(messageId)}`,
    { method: 'DELETE' }
  );
  return response.data;
}

export async function toggleMessageReaction(
  messageId: string,
  emoji: string
): Promise<{
  messageId: string;
  conversationId: string;
  reactions: MessageReactionSummary[];
}> {
  const response = await apiRequest<
    DataResponse<{
      messageId: string;
      conversationId: string;
      reactions: MessageReactionSummary[];
    }>
  >(`/messages/${encodeURIComponent(messageId)}/reactions`, {
    method: 'POST',
    body: { emoji },
  });
  return response.data;
}

export async function starMessage(messageId: string): Promise<void> {
  await apiRequest<{ success: boolean }>(
    `/messages/${encodeURIComponent(messageId)}/star`,
    { method: 'POST' }
  );
}

export async function unstarMessage(messageId: string): Promise<void> {
  await apiRequest<{ success: boolean }>(
    `/messages/${encodeURIComponent(messageId)}/star`,
    { method: 'DELETE' }
  );
}

export async function getStarredMessages(): Promise<Message[]> {
  const response = await apiRequest<DataResponse<Message[]>>('/messages/starred', {
    method: 'GET',
  });
  return response.data;
}
