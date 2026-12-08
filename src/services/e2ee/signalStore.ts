import {
  Direction,
  type KeyPairType,
  type SessionRecordType,
  type StorageType,
} from '@privacyresearch/libsignal-protocol-typescript';

import { arrayBufferToBase64, base64ToArrayBuffer } from './encoding';
import { FileKeyValueAdapter, type KeyValueAdapter } from './storage';

type SerializedKeyPair = { pubKey: string; privKey: string };

function serializeKeyPair(kp: KeyPairType): SerializedKeyPair {
  return {
    pubKey: arrayBufferToBase64(kp.pubKey),
    privKey: arrayBufferToBase64(kp.privKey),
  };
}

function deserializeKeyPair(kp: SerializedKeyPair): KeyPairType {
  return {
    pubKey: base64ToArrayBuffer(kp.pubKey),
    privKey: base64ToArrayBuffer(kp.privKey),
  };
}

export type GroupSenderKeyRecord = {
  senderKeyId: string;
  keyBase64: string;
  createdAt: string;
};

export class CallinkSignalStore implements StorageType {
  private readonly adapter: KeyValueAdapter;

  constructor(userId: string, adapter?: KeyValueAdapter) {
    this.adapter = adapter ?? new FileKeyValueAdapter(userId);
  }

  async getDeviceId(): Promise<number | undefined> {
    return this.adapter.get<number>('meta:deviceId');
  }

  async setDeviceId(deviceId: number): Promise<void> {
    await this.adapter.set('meta:deviceId', deviceId);
  }

  async getNextPreKeyId(): Promise<number> {
    return (await this.adapter.get<number>('meta:nextPreKeyId')) ?? 1;
  }

  async setNextPreKeyId(nextId: number): Promise<void> {
    await this.adapter.set('meta:nextPreKeyId', nextId);
  }

  async getIdentityKeyPair(): Promise<KeyPairType | undefined> {
    const stored = await this.adapter.get<SerializedKeyPair>('identityKey');
    return stored ? deserializeKeyPair(stored) : undefined;
  }

  async setIdentityKeyPair(kp: KeyPairType): Promise<void> {
    await this.adapter.set('identityKey', serializeKeyPair(kp));
  }

  async getLocalRegistrationId(): Promise<number | undefined> {
    return this.adapter.get<number>('registrationId');
  }

  async setLocalRegistrationId(registrationId: number): Promise<void> {
    await this.adapter.set('registrationId', registrationId);
  }

  async isTrustedIdentity(
    identifier: string,
    identityKey: ArrayBuffer,
    _direction: Direction
  ): Promise<boolean> {
    const existing = await this.adapter.get<string>(`identity:${identifier}`);
    if (!existing) return true;
    return existing === arrayBufferToBase64(identityKey);
  }

  async saveIdentity(
    encodedAddress: string,
    publicKey: ArrayBuffer,
    _nonblockingApproval?: boolean
  ): Promise<boolean> {
    const next = arrayBufferToBase64(publicKey);
    const existing = await this.adapter.get<string>(
      `identity:${encodedAddress}`
    );
    await this.adapter.set(`identity:${encodedAddress}`, next);
    return Boolean(existing && existing !== next);
  }

  async getRemoteIdentityKey(
    encodedAddress: string
  ): Promise<string | undefined> {
    return this.adapter.get<string>(`identity:${encodedAddress}`);
  }

  async loadPreKey(keyId: string | number): Promise<KeyPairType | undefined> {
    const stored = await this.adapter.get<SerializedKeyPair>(`preKey:${keyId}`);
    return stored ? deserializeKeyPair(stored) : undefined;
  }

  async storePreKey(
    keyId: string | number,
    keyPair: KeyPairType
  ): Promise<void> {
    await this.adapter.set(`preKey:${keyId}`, serializeKeyPair(keyPair));
  }

  async removePreKey(keyId: string | number): Promise<void> {
    await this.adapter.remove(`preKey:${keyId}`);
  }

  async loadSignedPreKey(
    keyId: string | number
  ): Promise<KeyPairType | undefined> {
    const stored = await this.adapter.get<SerializedKeyPair>(
      `signedPreKey:${keyId}`
    );
    return stored ? deserializeKeyPair(stored) : undefined;
  }

  async storeSignedPreKey(
    keyId: string | number,
    keyPair: KeyPairType
  ): Promise<void> {
    await this.adapter.set(
      `signedPreKey:${keyId}`,
      serializeKeyPair(keyPair)
    );
  }

  async removeSignedPreKey(keyId: string | number): Promise<void> {
    await this.adapter.remove(`signedPreKey:${keyId}`);
  }

  async loadSession(
    encodedAddress: string
  ): Promise<SessionRecordType | undefined> {
    return this.adapter.get<SessionRecordType>(`session:${encodedAddress}`);
  }

  async storeSession(
    encodedAddress: string,
    record: SessionRecordType
  ): Promise<void> {
    await this.adapter.set(`session:${encodedAddress}`, record);
  }

  async removeSession(encodedAddress: string): Promise<void> {
    await this.adapter.remove(`session:${encodedAddress}`);
    await this.adapter.remove(`identity:${encodedAddress}`);
  }

  async getKnownDeviceIdsForUser(userId: string): Promise<number[]> {
    const allKeys = await this.adapter.keys();
    const prefix = `session:${userId}.`;
    const ids: number[] = [];
    for (const key of allKeys) {
      if (key.startsWith(prefix)) {
        const num = Number(key.slice(prefix.length));
        if (Number.isInteger(num) && num > 0) {
          ids.push(num);
        }
      }
    }
    return ids;
  }

  async setGroupSenderKey(
    conversationId: string,
    senderUserId: string,
    record: GroupSenderKeyRecord
  ): Promise<void> {
    await this.adapter.set(
      `groupKey:${conversationId}:${senderUserId}:${record.senderKeyId}`,
      record
    );
    await this.adapter.set(
      `groupKeyLatest:${conversationId}:${senderUserId}`,
      record
    );
  }

  async getLatestGroupSenderKey(
    conversationId: string,
    senderUserId: string
  ): Promise<GroupSenderKeyRecord | undefined> {
    return this.adapter.get<GroupSenderKeyRecord>(
      `groupKeyLatest:${conversationId}:${senderUserId}`
    );
  }

  async getGroupSenderKeyById(
    conversationId: string,
    senderUserId: string,
    senderKeyId: string
  ): Promise<GroupSenderKeyRecord | undefined> {
    return this.adapter.get<GroupSenderKeyRecord>(
      `groupKey:${conversationId}:${senderUserId}:${senderKeyId}`
    );
  }

  async clearOutgoingGroupSenderKey(
    conversationId: string,
    myUserId: string
  ): Promise<void> {
    await this.adapter.remove(`groupKeyLatest:${conversationId}:${myUserId}`);
  }

  async getVerifiedFingerprint(
    remoteUserId: string
  ): Promise<string | undefined> {
    return this.adapter.get<string>(`verified:${remoteUserId}`);
  }

  async setVerifiedFingerprint(
    remoteUserId: string,
    fingerprint: string
  ): Promise<void> {
    await this.adapter.set(`verified:${remoteUserId}`, fingerprint);
  }

  async getCachedPlaintext(messageId: string): Promise<string | undefined> {
    return this.adapter.get<string>(`plain:${messageId}`);
  }

  async setCachedPlaintext(
    messageId: string,
    payloadJson: string
  ): Promise<void> {
    await this.adapter.set(`plain:${messageId}`, payloadJson);
  }
}
