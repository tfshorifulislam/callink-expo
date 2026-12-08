import { API_BASE_URL } from '@/constants/api';
import type {
  Message,
  MessageReactionSummary,
  PaginationMeta,
  SendMessageInput,
} from '@/types/chat';
import { ApiError, apiRequest, getApiAccessToken } from './client';
import {
  normalizeAttachmentMimeType,
  readLocalFileAsArrayBuffer,
} from './upload-utils';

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

export function resolveAttachmentUrl(attachmentPath: string | null | undefined): string | null {
  if (!attachmentPath) return null;
  if (/^https?:\/\//i.test(attachmentPath)) return attachmentPath;
  const normalized = attachmentPath.startsWith('/') ? attachmentPath : `/${attachmentPath}`;
  return `${API_BASE_URL}${normalized}`;
}

export type UploadedAttachmentToken = {
  attachmentToken: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
};

type UploadAttachmentResponse = {
  success?: boolean;
  data?: UploadedAttachmentToken;
  message?: string;
  code?: string;
};

const UPLOAD_TIMEOUT_MS = 120_000;

export async function uploadAttachmentFile(
  conversationId: string,
  input: {
    data: ArrayBuffer;
    fileName: string;
    mimeType?: string;
  },
  onProgress?: (percent: number) => void
): Promise<UploadedAttachmentToken> {
  const safeFileName = input.fileName || `attachment-${Date.now()}`;
  const contentType =
    input.mimeType || 'application/octet-stream';

  if (!input.data || input.data.byteLength === 0) {
    throw new ApiError('Selected file is empty.', 400, 'EMPTY_ATTACHMENT');
  }

  const params = new URLSearchParams();
  params.set('fileName', safeFileName);

  const url = `${API_BASE_URL}/conversations/${encodeURIComponent(
    conversationId
  )}/attachments/upload?${params.toString()}`;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.timeout = UPLOAD_TIMEOUT_MS;

    const token = getApiAccessToken();
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.setRequestHeader('Content-Type', contentType);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0 && onProgress) {
        onProgress(Math.min(98, Math.round((event.loaded / event.total) * 98)));
      }
    };

    xhr.onload = () => {
      let parsed: UploadAttachmentResponse | null = null;

      try {
        parsed = JSON.parse(xhr.responseText) as UploadAttachmentResponse;
      } catch {
        parsed = null;
      }

      if (
        xhr.status >= 200 &&
        xhr.status < 300 &&
        parsed?.data?.attachmentToken
      ) {
        onProgress?.(100);
        resolve(parsed.data);
        return;
      }

      if (xhr.status === 413) {
        reject(
          new ApiError(
            'This file is too large for the server upload limit.',
            413,
            'PAYLOAD_TOO_LARGE'
          )
        );
        return;
      }

      reject(
        new ApiError(
          parsed?.message || `Upload failed (${xhr.status})`,
          xhr.status,
          parsed?.code
        )
      );
    };

    xhr.onerror = () => {
      reject(
        new ApiError('Network error during file upload', 0, 'NETWORK_ERROR')
      );
    };

    xhr.ontimeout = () => {
      reject(new ApiError('File upload timed out.', 408, 'TIMEOUT'));
    };

    xhr.onabort = () => {
      reject(new ApiError('File upload was cancelled.', 0, 'UPLOAD_CANCELLED'));
    };

    xhr.send(input.data);
  });
}

export async function sendAttachmentMessage(
  conversationId: string,
  input: {
    uri: string;
    fileName: string;
    mimeType?: string;
    replyToId?: string;
  },
  onProgress?: (percent: number) => void
): Promise<Message> {
  const safeFileName = input.fileName || `attachment-${Date.now()}`;
  const contentType = normalizeAttachmentMimeType(input.mimeType, safeFileName);
  const buffer = await readLocalFileAsArrayBuffer(input.uri);

  if (!buffer || buffer.byteLength === 0) {
    throw new ApiError('Selected file is empty.', 400, 'EMPTY_ATTACHMENT');
  }

  return new Promise((resolve, reject) => {
    const params = new URLSearchParams();
    params.set('fileName', safeFileName);
    if (input.replyToId) {
      params.set('replyToId', input.replyToId);
    }

    const url = `${API_BASE_URL}/conversations/${encodeURIComponent(
      conversationId
    )}/attachments?${params.toString()}`;

    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);

    const token = getApiAccessToken();
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.setRequestHeader('Content-Type', contentType);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0 && onProgress) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          success?: boolean;
          data?: Message;
          message?: string;
          code?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.data) {
          onProgress?.(100);
          resolve(parsed.data);
          return;
        }
        reject(
          new ApiError(
            parsed.message || `Upload failed (${xhr.status})`,
            xhr.status,
            parsed.code
          )
        );
      } catch {
        reject(new ApiError(`Upload failed (${xhr.status})`, xhr.status));
      }
    };

    xhr.onerror = () => {
      reject(new ApiError('Network error during file upload', 0, 'NETWORK_ERROR'));
    };

    xhr.send(buffer);
  });
}
