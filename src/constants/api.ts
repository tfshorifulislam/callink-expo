import Constants from 'expo-constants';
import { Platform } from 'react-native';

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}

function resolveDefaultApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (envUrl && envUrl.trim().length > 0) {
    return normalizeBaseUrl(envUrl);
  }

  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const host = hostUri.split(':')[0]?.trim();
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return `http://${host}:8000/api`;
    }
  }

  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:8000/api';
  }

  return 'http://localhost:8000/api';
}

export const API_BASE_URL = resolveDefaultApiBaseUrl();

function resolveSocketUrl(): string {
  const envSocket = process.env.EXPO_PUBLIC_SOCKET_URL;
  if (envSocket && envSocket.trim().length > 0) {
    return envSocket.trim().replace(/\/+$/, '');
  }
  const normalizedApi = API_BASE_URL.replace(/\/api$/i, '');
  if (normalizedApi.includes('qbchat.vercel.app')) {
    return 'https://message-webapp-server.onrender.com';
  }
  return normalizedApi;
}

export const SOCKET_URL = resolveSocketUrl();
