import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const isWeb = Platform.OS === 'web';

function getWebStorage(): Storage | null {
  if (typeof globalThis.localStorage === 'undefined') {
    return null;
  }

  return globalThis.localStorage;
}

export async function getStoredValue(key: string): Promise<string | null> {
  if (isWeb) {
    try {
      return getWebStorage()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

export async function setStoredValue(key: string, value: string): Promise<void> {
  if (isWeb) {
    const storage = getWebStorage();

    if (!storage) {
      throw new Error('Local storage is unavailable.');
    }

    storage.setItem(key, value);
    return;
  }

  await SecureStore.setItemAsync(key, value);
}

export async function deleteStoredValue(key: string): Promise<void> {
  if (isWeb) {
    try {
      getWebStorage()?.removeItem(key);
    } catch {
      return;
    }

    return;
  }

  await SecureStore.deleteItemAsync(key);
}
