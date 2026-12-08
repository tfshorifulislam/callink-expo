import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const PUSH_TOKEN_KEY = 'callink.push-token';

export async function getStoredPushToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return null;
  }

  try {
    return await SecureStore.getItemAsync(PUSH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function saveStoredPushToken(token: string): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }

  try {
    await SecureStore.setItemAsync(PUSH_TOKEN_KEY, token);
  } catch {
    // Persisting the token is best-effort; registration still works this session.
  }
}

export async function clearStoredPushToken(): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }

  try {
    await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY);
  } catch {
    // Ignore storage cleanup failures.
  }
}
