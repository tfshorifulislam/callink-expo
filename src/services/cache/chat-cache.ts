import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import type { Chat, Message } from '@/types/chat';

const isWeb = Platform.OS === 'web';
const CACHE_ROOT_DIR = 'callink-cache';

function safeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function getCacheDir(userId: string): Directory {
  return new Directory(Paths.document, CACHE_ROOT_DIR, safeSegment(userId));
}

async function readJsonFile<T>(userId: string, fileName: string): Promise<T | null> {
  if (!userId) return null;

  if (isWeb) {
    try {
      const raw = globalThis.localStorage?.getItem(`callink.cache.${userId}.${fileName}`);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }

  try {
    const file = new File(getCacheDir(userId), fileName);
    if (!file.exists) return null;
    const raw = await file.text();
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function writeJsonFile(userId: string, fileName: string, data: unknown): Promise<void> {
  if (!userId) return;
  const serialized = JSON.stringify(data);

  if (isWeb) {
    try {
      globalThis.localStorage?.setItem(`callink.cache.${userId}.${fileName}`, serialized);
    } catch {
      // Ignore web quota errors
    }
    return;
  }

  try {
    const dir = getCacheDir(userId);
    if (!dir.exists) {
      dir.create({ intermediates: true, idempotent: true });
    }
    const file = new File(dir, fileName);
    file.create({ intermediates: true, overwrite: true });
    file.write(serialized);
  } catch {
    // Non-fatal cache write error
  }
}

export async function loadCachedConversations(userId: string): Promise<Chat[]> {
  const data = await readJsonFile<Chat[]>(userId, 'conversations.json');
  return Array.isArray(data) ? data : [];
}

export async function saveCachedConversations(
  userId: string,
  chats: Chat[]
): Promise<void> {
  await writeJsonFile(userId, 'conversations.json', chats);
}

export async function loadCachedMessages(
  userId: string,
  conversationId: string
): Promise<Message[]> {
  if (!conversationId) return [];
  const data = await readJsonFile<Message[]>(
    userId,
    `messages-${safeSegment(conversationId)}.json`
  );
  return Array.isArray(data) ? data : [];
}

export async function saveCachedMessages(
  userId: string,
  conversationId: string,
  messages: Message[]
): Promise<void> {
  if (!conversationId) return;
  // Keep latest 200 persisted messages per conversation to bound disk usage
  const trimmed = messages.slice(-200);
  await writeJsonFile(userId, `messages-${safeSegment(conversationId)}.json`, trimmed);
}

export async function clearUserChatCache(userId: string): Promise<void> {
  if (!userId) return;

  if (isWeb) {
    try {
      const prefix = `callink.cache.${userId}.`;
      const storage = globalThis.localStorage;
      if (!storage) return;
      for (let i = storage.length - 1; i >= 0; i -= 1) {
        const key = storage.key(i);
        if (key?.startsWith(prefix)) {
          storage.removeItem(key);
        }
      }
    } catch {
      // Ignore
    }
    return;
  }

  try {
    const dir = getCacheDir(userId);
    if (dir.exists) {
      dir.delete();
    }
  } catch {
    // Ignore
  }
}
