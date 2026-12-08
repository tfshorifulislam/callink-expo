import Constants from 'expo-constants';
import { Platform } from 'react-native';

export const PRODUCTION_BACKEND_ORIGIN = 'https://message-webapp-server.onrender.com';

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}

function resolveDefaultApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (envUrl && envUrl.trim().length > 0) {
    return normalizeBaseUrl(envUrl);
  }

  if (!__DEV__) {
    return `${PRODUCTION_BACKEND_ORIGIN}/api`;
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
  return API_BASE_URL.replace(/\/api$/i, '');
}

export const SOCKET_URL = resolveSocketUrl();
