import type { PublicUser, UserPrivacySettings, UserProfile } from '@/types/chat';
import { apiRequest } from './client';

type DataResponse<T> = {
  success: boolean;
  data: T;
};

export type UpdateProfileInput = {
  name?: string;
  username?: string;
  bio?: string;
  avatarUrl?: string | null;
};

export async function getMyProfile(): Promise<UserProfile> {
  const response = await apiRequest<DataResponse<UserProfile>>('/users/me', {
    method: 'GET',
  });
  return response.data;
}

export async function updateMyProfile(
  input: UpdateProfileInput
): Promise<UserProfile> {
  const response = await apiRequest<DataResponse<UserProfile>>('/users/me', {
    method: 'PATCH',
    body: input,
  });
  return response.data;
}

export async function updateMySettings(
  settings: Partial<UserPrivacySettings>
): Promise<UserPrivacySettings> {
  const response = await apiRequest<DataResponse<UserPrivacySettings>>(
    '/users/me/settings',
    {
      method: 'PATCH',
      body: settings,
    }
  );
  return response.data;
}

export async function searchUsers(
  query: string,
  limit = 20
): Promise<PublicUser[]> {
  const response = await apiRequest<DataResponse<PublicUser[]>>('/users/search', {
    method: 'GET',
    query: { q: query, limit },
  });
  return response.data;
}

export async function getContacts(): Promise<PublicUser[]> {
  const response = await apiRequest<DataResponse<PublicUser[]>>('/users/contacts', {
    method: 'GET',
  });
  return response.data;
}

export async function getUserByUsername(username: string): Promise<PublicUser> {
  const cleaned = username.replace(/^@+/, '').trim();
  const response = await apiRequest<DataResponse<PublicUser>>(
    `/users/${encodeURIComponent(cleaned)}`,
    { method: 'GET' }
  );
  return response.data;
}

export async function getBlockedUsers(): Promise<PublicUser[]> {
  const response = await apiRequest<DataResponse<PublicUser[]>>('/users/blocked', {
    method: 'GET',
  });
  return response.data;
}

export async function blockUser(userId: string): Promise<void> {
  await apiRequest<DataResponse<unknown>>(
    `/users/${encodeURIComponent(userId)}/block`,
    { method: 'POST' }
  );
}

export async function unblockUser(userId: string): Promise<void> {
  await apiRequest<DataResponse<unknown>>(
    `/users/${encodeURIComponent(userId)}/block`,
    { method: 'DELETE' }
  );
}

export type PushPlatform = 'android' | 'ios' | 'web';

export async function registerPushToken(
  token: string,
  platform: PushPlatform
): Promise<void> {
  await apiRequest<DataResponse<unknown>>('/users/push-token', {
    method: 'POST',
    body: { token, platform },
    timeoutMs: 15_000,
  });
}

export async function unregisterPushToken(token: string): Promise<void> {
  await apiRequest<DataResponse<unknown>>('/users/push-token', {
    method: 'DELETE',
    body: { token },
    timeoutMs: 5_000,
  });
}
