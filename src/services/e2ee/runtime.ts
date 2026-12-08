import { setWebCrypto } from '@privacyresearch/libsignal-protocol-typescript';
import msrcryptoModule from '@privacyresearch/libsignal-protocol-typescript/lib/msrcrypto';
import * as ExpoCrypto from 'expo-crypto';

type MsrCryptoShape = {
  subtle: SubtleCrypto;
  getRandomValues<T extends ArrayBufferView>(array: T): T;
};

function resolveMsrCrypto(): MsrCryptoShape {
  const moduleValue = msrcryptoModule as unknown as
    | (MsrCryptoShape & { default?: MsrCryptoShape })
    | undefined;
  const resolved = moduleValue?.default ?? moduleValue;
  if (!resolved || !resolved.subtle) {
    throw new Error('E2EE crypto runtime is unavailable on this platform');
  }
  return resolved;
}

const msrCrypto = resolveMsrCrypto();

export const e2eeCrypto = {
  subtle: msrCrypto.subtle,
  getRandomValues<T extends ArrayBufferView>(array: T): T {
    return ExpoCrypto.getRandomValues(
      array as unknown as Uint8Array
    ) as unknown as T;
  },
  randomUUID(): string {
    return ExpoCrypto.randomUUID();
  },
} as unknown as Crypto;

let configured = false;

export function ensureE2eeRuntime(): Crypto {
  if (configured) return e2eeCrypto;

  setWebCrypto(e2eeCrypto);

  const globalObject = globalThis as unknown as { crypto?: Crypto };
  const existing = globalObject.crypto;
  if (!existing || !existing.subtle || !existing.getRandomValues) {
    try {
      Object.defineProperty(globalThis, 'crypto', {
        configurable: true,
        enumerable: false,
        value: e2eeCrypto,
        writable: true,
      });
    } catch {
      globalObject.crypto = e2eeCrypto;
    }
  }

  configured = true;
  return e2eeCrypto;
}
