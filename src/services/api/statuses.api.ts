import { API_BASE_URL } from '@/constants/api';
import type { PaginatedStatuses, StatusItem } from '@/types/chat';
import { ApiError, apiRequest, getApiAccessToken } from './client';

type DataResponse<T> = {
  success: boolean;
  data: T;
};

type PaginatedStatusesResponse = {
  success: boolean;
  data: StatusItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

export function resolveStatusMediaUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  const normalized = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
  return `${API_BASE_URL}${normalized}`;
}

export async function getPublicStatuses(params?: {
  page?: number;
  limit?: number;
  userId?: string;
  excludeMine?: boolean;
}): Promise<PaginatedStatuses> {
  const response = await apiRequest<PaginatedStatusesResponse>('/statuses', {
    method: 'GET',
    query: {
      page: params?.page ?? 1,
      limit: params?.limit ?? 10,
      userId: params?.userId,
      excludeMine: params?.excludeMine ? 'true' : undefined,
    },
  });

  return {
    items: response.data,
    pagination: response.pagination,
  };
}

export async function getStatusById(statusId: string): Promise<StatusItem> {
  const response = await apiRequest<DataResponse<StatusItem>>(
    `/statuses/${encodeURIComponent(statusId)}`,
    { method: 'GET' }
  );
  return response.data;
}

export async function createTextStatus(input: {
  textContent: string;
  backgroundColor?: string;
}): Promise<StatusItem> {
  const response = await apiRequest<DataResponse<StatusItem>>('/statuses', {
    method: 'POST',
    body: input,
  });
  return response.data;
}

export async function createImageStatus(
  input: {
    uri: string;
    fileName: string;
    mimeType: string;
    caption?: string;
  },
  onProgress?: (percent: number) => void
): Promise<StatusItem> {
  const fileRes = await fetch(input.uri);
  const blob = await fileRes.blob();

  return new Promise((resolve, reject) => {
    const params = new URLSearchParams();
    params.set('fileName', input.fileName || 'status.jpg');
    if (input.caption?.trim()) {
      params.set('caption', input.caption.trim());
    }

    const url = `${API_BASE_URL}/statuses/image?${params.toString()}`;
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);

    const token = getApiAccessToken();
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.setRequestHeader('Content-Type', input.mimeType || blob.type || 'image/jpeg');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0 && onProgress) {
        onProgress(Math.min(95, Math.round((event.loaded / event.total) * 95)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          success?: boolean;
          data?: StatusItem;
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
            parsed.message || `Status upload failed (${xhr.status})`,
            xhr.status,
            parsed.code
          )
        );
      } catch {
        reject(new ApiError(`Status upload failed (${xhr.status})`, xhr.status));
      }
    };

    xhr.onerror = () => {
      reject(new ApiError('Network error during status upload', 0, 'NETWORK_ERROR'));
    };

    xhr.send(blob);
  });
}

export async function deleteStatus(statusId: string): Promise<void> {
  await apiRequest<{ success: boolean }>(
    `/statuses/${encodeURIComponent(statusId)}`,
    { method: 'DELETE' }
  );
}

export async function shareStatus(
  statusId: string,
  conversationIds: string[]
): Promise<{ status: StatusItem; conversationIds: string[] }> {
  const response = await apiRequest<
    DataResponse<{ status: StatusItem; conversationIds: string[] }>
  >(`/statuses/${encodeURIComponent(statusId)}/share`, {
    method: 'POST',
    body: { conversationIds },
  });
  return response.data;
}

export async function toggleStatusReaction(
  statusId: string,
  reacted?: boolean
): Promise<{
  statusId: string;
  reactionCount: number;
  reactedByMe: boolean;
}> {
  const response = await apiRequest<
    DataResponse<{
      statusId: string;
      reactionCount: number;
      reactedByMe: boolean;
    }>
  >(`/statuses/${encodeURIComponent(statusId)}/reaction`, {
    method: 'POST',
    body: typeof reacted === 'boolean' ? { reacted } : {},
  });
  return response.data;
}
