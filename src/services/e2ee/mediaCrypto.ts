import { gcm } from '@noble/ciphers/aes.js';
import {
  CryptoDigestAlgorithm,
  digest as cryptoDigest,
  getRandomValues,
} from 'expo-crypto';

import { arrayBufferToBase64, base64ToArrayBuffer } from './encoding';

export type EncryptedMediaBytes = {
  ciphertext: ArrayBuffer;
  keyBase64: string;
  ivBase64: string;
  sha256Base64: string;
};

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
}

export function randomBytes(length: number): Uint8Array {
  return getRandomValues(new Uint8Array(length));
}

export function encryptAesGcm(
  plaintext: Uint8Array,
  key: Uint8Array,
  iv: Uint8Array = randomBytes(12)
): { ciphertext: Uint8Array; iv: Uint8Array } {
  return {
    ciphertext: gcm(key, iv).encrypt(plaintext),
    iv,
  };
}

export function decryptAesGcm(
  ciphertext: Uint8Array,
  key: Uint8Array,
  iv: Uint8Array
): Uint8Array {
  try {
    return gcm(key, iv).decrypt(ciphertext);
  } catch {
    throw new Error(
      'Encrypted media could not be decrypted (invalid key or corrupted data)'
    );
  }
}

export async function sha256Base64(
  data: ArrayBuffer | Uint8Array
): Promise<string> {
  const source = data instanceof Uint8Array ? data : new Uint8Array(data);
  const buffer =
    source.byteOffset === 0 && source.byteLength === source.buffer.byteLength
      ? (source.buffer as ArrayBuffer)
      : toArrayBuffer(source);
  const digest = await cryptoDigest(CryptoDigestAlgorithm.SHA256, buffer);
  return arrayBufferToBase64(digest);
}

export async function encryptMediaBytes(
  plaintextBuffer: ArrayBuffer
): Promise<EncryptedMediaBytes> {
  const key = randomBytes(32);
  const { ciphertext, iv } = encryptAesGcm(
    new Uint8Array(plaintextBuffer),
    key
  );
  const sha256 = await sha256Base64(ciphertext);

  return {
    ciphertext: toArrayBuffer(ciphertext),
    keyBase64: arrayBufferToBase64(toArrayBuffer(key)),
    ivBase64: arrayBufferToBase64(toArrayBuffer(iv)),
    sha256Base64: sha256,
  };
}

export async function decryptMediaArrayBuffer(
  ciphertext: ArrayBuffer,
  keyBase64: string,
  ivBase64: string,
  expectedSha256Base64?: string
): Promise<ArrayBuffer> {
  const ciphertextBytes = new Uint8Array(ciphertext);

  if (expectedSha256Base64) {
    const actual = await sha256Base64(ciphertextBytes);
    if (actual !== expectedSha256Base64) {
      throw new Error(
        'Encrypted media integrity check failed (SHA-256 mismatch)'
      );
    }
  }

  const plaintext = decryptAesGcm(
    ciphertextBytes,
    new Uint8Array(base64ToArrayBuffer(keyBase64)),
    new Uint8Array(base64ToArrayBuffer(ivBase64))
  );

  return toArrayBuffer(plaintext);
}
