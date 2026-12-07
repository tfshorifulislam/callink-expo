import { API_BASE_URL } from '@/constants/api';
import type { PaginatedStatuses, StatusItem } from '@/types/chat';
import { apiRequest } from './client';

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
      limit: params?.limit ?? 20,
      userId: params?.userId,
      excludeMine: params?.excludeMine ? 'true' : undefined,
    },
  });

  return {
    items: response.data,
    pagination: response.pagination,
  };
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

export async function deleteStatus(statusId: string): Promise<void> {
  await apiRequest<{ success: boolean }>(
    `/statuses/${encodeURIComponent(statusId)}`,
    { method: 'DELETE' }
  );
}

export async function toggleStatusReaction(statusId: string): Promise<{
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
  });
  return response.data;
}
