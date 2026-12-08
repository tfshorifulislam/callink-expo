import { Directory, File, Paths } from 'expo-file-system';

import { getApiAccessToken, ApiError } from '@/services/api/client';
import type { EncryptedMediaDescriptor } from '@/types/chat';

import { decryptMediaArrayBuffer } from './mediaCrypto';

const CACHE_DIRECTORY = new Directory(Paths.cache, 'callink-decrypted');

function ensureCacheDirectory(): void {
  if (!CACHE_DIRECTORY.exists) {
    CACHE_DIRECTORY.create({ idempotent: true, intermediates: true });
  }
}

function sanitizeFileName(fileName: string): string {
  return (fileName || 'attachment')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .slice(-80);
}

export async function decryptAttachmentToFile(
  messageId: string,
  remoteUrl: string,
  descriptor: EncryptedMediaDescriptor
): Promise<string> {
  ensureCacheDirectory();

  const cacheKey = `${messageId}-${descriptor.sha256Base64.slice(
    0,
    16
  )}-${sanitizeFileName(descriptor.fileName)}`;
  const file = new File(CACHE_DIRECTORY, cacheKey);

  if (file.exists) {
    return file.uri;
  }

  const headers: Record<string, string> = {};
  const token = getApiAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(remoteUrl, { headers });
  if (!response.ok) {
    throw new ApiError(
      `Download failed (${response.status})`,
      response.status
    );
  }

  const ciphertext = await response.arrayBuffer();
  if (ciphertext.byteLength === 0) {
    throw new ApiError('Attachment download was empty.', 0, 'EMPTY_ATTACHMENT');
  }

  const plaintext = await decryptMediaArrayBuffer(
    ciphertext,
    descriptor.keyBase64,
    descriptor.ivBase64,
    descriptor.sha256Base64 || undefined
  );

  if (!file.exists) {
    file.create({ intermediates: true, overwrite: true });
  }
  file.writeSync(new Uint8Array(plaintext));

  return file.uri;
}
