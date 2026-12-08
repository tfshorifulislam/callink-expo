import { API_BASE_URL } from '@/constants/api';
import type { PaginatedStatuses, StatusItem } from '@/types/chat';
import { ApiError, apiRequest, getApiAccessToken } from './client';
import {
  normalizeImageMimeType,
  normalizeVideoMimeType,
  readLocalFileAsArrayBuffer,
} from './upload-utils';

export const MAX_MOBILE_VIDEO_DURATION_SECONDS = 30;
export const MAX_MOBILE_VIDEO_BYTES = 30 * 1024 * 1024;

export type VideoStatusQuota = {
  limit: number;
  used: number;
  remaining: number;
};

type VideoUploadAuthResponse = {
  uploadUrl: string;
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  publicId: string;
  deliveryType: 'upload';
  uploadToken: string;
  quota: VideoStatusQuota;
};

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
    mimeType?: string;
    caption?: string;
  },
  onProgress?: (percent: number) => void
): Promise<StatusItem> {
  const safeFileName = input.fileName || `status-${Date.now()}.jpg`;
  const contentType = normalizeImageMimeType(input.mimeType, safeFileName);
  const buffer = await readLocalFileAsArrayBuffer(input.uri);

  if (!buffer || buffer.byteLength === 0) {
    throw new ApiError('Selected image file is empty.', 400, 'EMPTY_STATUS_IMAGE');
  }

  return new Promise((resolve, reject) => {
    const params = new URLSearchParams();
    params.set('fileName', safeFileName);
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
    xhr.setRequestHeader('Content-Type', contentType);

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

    xhr.send(buffer);
  });
}

export async function getVideoStatusQuota(): Promise<VideoStatusQuota> {
  const response = await apiRequest<DataResponse<VideoStatusQuota>>(
    '/statuses/video/quota',
    { method: 'GET' }
  );
  return response.data;
}

export async function createVideoStatus(
  input: {
    uri: string;
    fileName: string;
    mimeType?: string;
    byteSize: number;
    durationSeconds: number;
    width: number;
    height: number;
    caption?: string;
  },
  onProgress?: (percent: number) => void
): Promise<{ status: StatusItem; quota: VideoStatusQuota }> {
  if (input.durationSeconds > MAX_MOBILE_VIDEO_DURATION_SECONDS) {
    throw new ApiError(
      'Video duration cannot exceed 30 seconds.',
      400,
      'VIDEO_TOO_LONG'
    );
  }
  if (input.byteSize > MAX_MOBILE_VIDEO_BYTES) {
    throw new ApiError(
      'Video file cannot exceed 30 MB.',
      400,
      'VIDEO_TOO_LARGE'
    );
  }

  const safeFileName = input.fileName || `status-${Date.now()}.mp4`;
  const mimeType = normalizeVideoMimeType(input.mimeType, safeFileName);

  const authRes = await apiRequest<DataResponse<VideoUploadAuthResponse>>(
    '/statuses/video/authorize',
    {
      method: 'POST',
      body: {
        fileName: safeFileName,
        mimeType,
        byteSize: input.byteSize,
        durationSeconds: input.durationSeconds,
      },
    }
  );
  const auth = authRes.data;
  onProgress?.(5);

  const cloudResult = await new Promise<{
    public_id: string;
    secure_url: string;
    bytes: number;
    duration?: number;
    width?: number;
    height?: number;
  }>((resolve, reject) => {
    const form = new FormData();
    form.append('file', {
      uri: input.uri,
      name: safeFileName,
      type: mimeType,
    } as unknown as Blob);
    form.append('api_key', auth.apiKey);
    form.append('timestamp', String(auth.timestamp));
    form.append('signature', auth.signature);
    form.append('folder', auth.folder);
    form.append('public_id', auth.publicId);
    form.append('type', auth.deliveryType);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', auth.uploadUrl, true);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0 && onProgress) {
        onProgress(
          Math.min(92, Math.max(5, Math.round((event.loaded / event.total) * 92)))
        );
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          public_id?: string;
          secure_url?: string;
          bytes?: number;
          duration?: number;
          width?: number;
          height?: number;
          error?: { message?: string };
        };
        if (
          xhr.status >= 200 &&
          xhr.status < 300 &&
          parsed.public_id &&
          parsed.secure_url
        ) {
          resolve({
            public_id: parsed.public_id,
            secure_url: parsed.secure_url,
            bytes: Number(parsed.bytes ?? input.byteSize),
            duration: parsed.duration,
            width: parsed.width,
            height: parsed.height,
          });
          return;
        }
        reject(
          new ApiError(
            parsed.error?.message || `Cloudinary video upload failed (${xhr.status})`,
            xhr.status
          )
        );
      } catch {
        reject(
          new ApiError(`Cloudinary video upload failed (${xhr.status})`, xhr.status)
        );
      }
    };

    xhr.onerror = () => {
      reject(new ApiError('Network error during video upload', 0, 'NETWORK_ERROR'));
    };

    xhr.send(form);
  });

  onProgress?.(95);
  const finalizeRes = await apiRequest<{
    success: boolean;
    data: StatusItem;
    quota: VideoStatusQuota;
  }>('/statuses/video', {
    method: 'POST',
    body: {
      uploadToken: auth.uploadToken,
      publicId: cloudResult.public_id,
      secureUrl: cloudResult.secure_url,
      bytes: cloudResult.bytes,
      durationSeconds: cloudResult.duration ?? input.durationSeconds,
      width: cloudResult.width ?? input.width,
      height: cloudResult.height ?? input.height,
      mimeType,
      caption: input.caption?.trim() || undefined,
    },
  });
  onProgress?.(100);

  return {
    status: finalizeRes.data,
    quota: finalizeRes.quota,
  };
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
