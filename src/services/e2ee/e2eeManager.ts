import {
  FingerprintGenerator,
  KeyHelper,
  SessionBuilder,
  SessionCipher,
  SignalProtocolAddress,
} from '@privacyresearch/libsignal-protocol-typescript';

import type { EncryptedEnvelope } from '@/types/chat';

import {
  getUserPreKeyBundles,
  listE2eeDevices,
  registerE2eeDevice,
  replenishE2eePreKeys,
  revokeE2eeDevice,
  type DevicePreKeyBundleDto,
  type DeviceSummaryDto,
} from '@/services/api/e2ee.api';

import {
  arrayBufferToBase64,
  arrayBufferToUtf8,
  base64ToArrayBuffer,
  base64ToBinaryString,
  binaryStringToBase64,
  utf8ToArrayBuffer,
} from './encoding';
import {
  decryptMediaArrayBuffer,
  encryptAesGcm,
  encryptMediaBytes,
} from './mediaCrypto';
import { ensureE2eeRuntime } from './runtime';
import { CallinkSignalStore } from './signalStore';

export type E2eeMediaDescriptor = {
  keyBase64: string;
  ivBase64: string;
  sha256Base64: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  durationMs?: number;
  waveform?: number[];
};

export type E2eeSharedStatusMetadata = {
  statusId: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
};

export type E2eePlaintextPayload =
  | {
      kind: 'text';
      text: string;
      replyToId?: string | null;
      sharedStatus?: E2eeSharedStatusMetadata | null;
      sentAt: string;
    }
  | {
      kind: 'media';
      caption?: string;
      media: E2eeMediaDescriptor;
      sharedStatus?: E2eeSharedStatusMetadata | null;
      sentAt: string;
    }
  | {
      kind: 'sender_key_distribution';
      conversationId: string;
      senderKeyId: string;
      keyBase64: string;
      sentAt: string;
    }
  | {
      kind: 'group_ciphertext';
      conversationId: string;
      senderKeyId: string;
      ivBase64: string;
      ciphertextBase64: string;
    }
  | {
      kind: 'call_key_distribution';
      callId: string;
      conversationId: string;
      callKeyBase64: string;
      sentAt: string;
    };

export type E2eeApiAdapter = {
  registerDevice: typeof registerE2eeDevice;
  listDevices: typeof listE2eeDevices;
  replenishPreKeys: typeof replenishE2eePreKeys;
  revokeDevice: typeof revokeE2eeDevice;
  getUserPreKeyBundles: typeof getUserPreKeyBundles;
};

const defaultApiAdapter: E2eeApiAdapter = {
  registerDevice: registerE2eeDevice,
  listDevices: listE2eeDevices,
  replenishPreKeys: replenishE2eePreKeys,
  revokeDevice: revokeE2eeDevice,
  getUserPreKeyBundles: getUserPreKeyBundles,
};

const SELF_ENVELOPE_TYPE = 9;
const GROUP_ENVELOPE_TYPE = 8;

const managerInstances = new Map<string, E2eeManager>();

export function getE2eeManager(userId: string): E2eeManager {
  let instance = managerInstances.get(userId);
  if (!instance) {
    instance = new E2eeManager(userId);
    managerInstances.set(userId, instance);
  }
  return instance;
}

function createCorrelationId(): string {
  return `e2ee-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

export class E2eeManager {
  private readonly store: CallinkSignalStore;
  private readonly api: E2eeApiAdapter;
  private deviceId: number | null = null;
  private initialized = false;
  private initPromise: Promise<number> | null = null;
  private selfKeyBase64: string | null = null;

  constructor(
    public readonly userId: string,
    options?: { store?: CallinkSignalStore; api?: E2eeApiAdapter }
  ) {
    this.store = options?.store ?? new CallinkSignalStore(userId);
    this.api = options?.api ?? defaultApiAdapter;
  }

  getStore(): CallinkSignalStore {
    return this.store;
  }

  getCurrentDeviceId(): number | null {
    return this.deviceId;
  }

  async ensureInitialized(deviceName = 'Callink Mobile'): Promise<number> {
    ensureE2eeRuntime();

    if (this.initialized && this.deviceId) {
      return this.deviceId;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    const cid = createCorrelationId();
    const crypto = ensureE2eeRuntime();

    const initAttempt = async (forceNewIdentity: boolean): Promise<number> => {
      let identityKeyPair = forceNewIdentity
        ? undefined
        : await this.store.getIdentityKeyPair();
      let registrationId = forceNewIdentity
        ? undefined
        : await this.store.getLocalRegistrationId();
      let deviceId = forceNewIdentity
        ? undefined
        : await this.store.getDeviceId();

      if (!identityKeyPair || !registrationId || !deviceId) {
        identityKeyPair = await KeyHelper.generateIdentityKeyPair();
        registrationId = KeyHelper.generateRegistrationId();
        deviceId =
          (crypto.getRandomValues(new Uint32Array(1))[0] % 900_000) + 100_000;

        await this.store.setIdentityKeyPair(identityKeyPair);
        await this.store.setLocalRegistrationId(registrationId);
        await this.store.setDeviceId(deviceId);
        if (forceNewIdentity) {
          await this.store.setNextPreKeyId(1);
        }
      }

      const reSigned = await KeyHelper.generateSignedPreKey(
        identityKeyPair,
        1
      );
      const signedPreKey = reSigned.keyPair;
      const signedPreKeySig = reSigned.signature;
      await this.store.storeSignedPreKey(1, signedPreKey);

      const nextPreKeyId = await this.store.getNextPreKeyId();
      const oneTimePreKeys: { keyId: number; publicKey: string }[] = [];
      const batchSize = nextPreKeyId === 1 ? 25 : 0;

      for (let i = 0; i < batchSize; i += 1) {
        const keyId = nextPreKeyId + i;
        const pk = await KeyHelper.generatePreKey(keyId);
        await this.store.storePreKey(keyId, pk.keyPair);
        oneTimePreKeys.push({
          keyId,
          publicKey: arrayBufferToBase64(pk.keyPair.pubKey),
        });
      }
      if (batchSize > 0) {
        await this.store.setNextPreKeyId(nextPreKeyId + batchSize);
      }

      await this.api.registerDevice({
        deviceId,
        deviceName,
        registrationId,
        identityKey: arrayBufferToBase64(identityKeyPair.pubKey),
        signedPreKey: {
          keyId: 1,
          publicKey: arrayBufferToBase64(signedPreKey.pubKey),
          signature: arrayBufferToBase64(signedPreKeySig),
        },
        oneTimePreKeys,
      });

      console.info('[E2EE] Local device initialized and registered', {
        correlationId: cid,
        userId: this.userId,
        deviceId,
        uploadedPreKeys: oneTimePreKeys.length,
      });

      this.deviceId = deviceId;
      this.initialized = true;
      return deviceId;
    };

    this.initPromise = (async () => {
      try {
        return await initAttempt(false);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('revoked') || msg.includes('DEVICE_REVOKED')) {
          console.warn(
            '[E2EE] Stored device was revoked; generating new identity',
            { userId: this.userId }
          );
          return await initAttempt(true);
        }
        console.warn('[E2EE] Device initialization failed', {
          userId: this.userId,
          error: msg,
        });
        throw err;
      }
    })().finally(() => {
      this.initPromise = null;
    });

    return this.initPromise;
  }

  async replenishPreKeysIfLow(): Promise<void> {
    const deviceId = await this.ensureInitialized();
    const devices = await this.api.listDevices();
    const mine = devices.find((d) => d.deviceId === deviceId && !d.isRevoked);
    if (!mine || mine.availablePreKeys >= 10) return;

    const nextId = await this.store.getNextPreKeyId();
    const batch: { keyId: number; publicKey: string }[] = [];
    for (let i = 0; i < 20; i += 1) {
      const keyId = nextId + i;
      const pk = await KeyHelper.generatePreKey(keyId);
      await this.store.storePreKey(keyId, pk.keyPair);
      batch.push({
        keyId,
        publicKey: arrayBufferToBase64(pk.keyPair.pubKey),
      });
    }
    await this.store.setNextPreKeyId(nextId + 20);
    await this.api.replenishPreKeys(deviceId, { oneTimePreKeys: batch });
  }

  async listDevices(): Promise<DeviceSummaryDto[]> {
    return this.api.listDevices();
  }

  async revokeDeviceById(deviceId: number): Promise<void> {
    await this.api.revokeDevice(deviceId);
    await this.handleDeviceRevoked(this.userId, deviceId);
  }

  async handleDeviceRevoked(userId: string, deviceId: number): Promise<void> {
    const addr = new SignalProtocolAddress(userId, deviceId).toString();
    await this.store.removeSession(addr);
  }

  private async getOrCreateSelfAesKey(): Promise<string> {
    if (this.selfKeyBase64) return this.selfKeyBase64;

    const stored = await this.store.getLatestGroupSenderKey(
      '__self__',
      this.userId
    );
    if (stored?.keyBase64) {
      this.selfKeyBase64 = stored.keyBase64;
      return stored.keyBase64;
    }

    const raw = ensureE2eeRuntime().getRandomValues(new Uint8Array(32));
    const keyBase64 = arrayBufferToBase64(raw.buffer);
    await this.store.setGroupSenderKey('__self__', this.userId, {
      senderKeyId: 'self-v1',
      keyBase64,
      createdAt: new Date().toISOString(),
    });
    this.selfKeyBase64 = keyBase64;
    return keyBase64;
  }

  private async encryptSelfEnvelope(
    myDeviceId: number,
    payloadJson: string
  ): Promise<EncryptedEnvelope> {
    const keyBase64 = await this.getOrCreateSelfAesKey();
    const { ciphertext, iv } = encryptAesGcm(
      new Uint8Array(utf8ToArrayBuffer(payloadJson)),
      new Uint8Array(base64ToArrayBuffer(keyBase64))
    );
    return {
      recipientUserId: this.userId,
      recipientDeviceId: myDeviceId,
      type: SELF_ENVELOPE_TYPE,
      body: JSON.stringify({
        ivBase64: arrayBufferToBase64(new Uint8Array(iv).buffer),
        ciphertextBase64: arrayBufferToBase64(new Uint8Array(ciphertext).buffer),
      }),
    };
  }

  private async decryptSelfEnvelope(
    body: string
  ): Promise<E2eePlaintextPayload> {
    const parsed = JSON.parse(body) as {
      ivBase64: string;
      ciphertextBase64: string;
    };
    const keyBase64 = await this.getOrCreateSelfAesKey();
    const plain = await decryptMediaArrayBuffer(
      base64ToArrayBuffer(parsed.ciphertextBase64),
      keyBase64,
      parsed.ivBase64
    );
    return JSON.parse(arrayBufferToUtf8(plain)) as E2eePlaintextPayload;
  }

  private async ensureSessionForBundle(
    bundle: DevicePreKeyBundleDto
  ): Promise<SignalProtocolAddress> {
    const address = new SignalProtocolAddress(bundle.userId, bundle.deviceId);
    const cipher = new SessionCipher(this.store, address);
    const hasSession = await cipher.hasOpenSession();
    if (!hasSession) {
      const builder = new SessionBuilder(this.store, address);
      await builder.processPreKey({
        registrationId: bundle.registrationId,
        identityKey: base64ToArrayBuffer(bundle.identityKey),
        signedPreKey: {
          keyId: bundle.signedPreKey.keyId,
          publicKey: base64ToArrayBuffer(bundle.signedPreKey.publicKey),
          signature: base64ToArrayBuffer(bundle.signedPreKey.signature),
        },
        preKey: bundle.oneTimePreKey
          ? {
              keyId: bundle.oneTimePreKey.keyId,
              publicKey: base64ToArrayBuffer(bundle.oneTimePreKey.publicKey),
            }
          : undefined,
      });
    }
    return address;
  }

  async encryptPairwisePayload(
    recipientUserIds: string[],
    payload: E2eePlaintextPayload
  ): Promise<{
    senderDeviceId: number;
    envelopes: EncryptedEnvelope[];
  }> {
    const cid = createCorrelationId();
    const senderDeviceId = await this.ensureInitialized();
    const payloadJson = JSON.stringify(payload);
    const plaintextBuffer = utf8ToArrayBuffer(payloadJson);
    const envelopes: EncryptedEnvelope[] = [];

    const uniqueUsers = Array.from(
      new Set([...recipientUserIds, this.userId])
    );
    let recipientDeviceCount = 0;
    const missingUsers: string[] = [];

    for (const targetUserId of uniqueUsers) {
      const deviceBundles = await this.api.getUserPreKeyBundles(
        targetUserId,
        undefined,
        false
      );
      console.info('[E2EE] Recipient device lookup', {
        correlationId: cid,
        senderUserId: this.userId,
        senderDeviceId,
        targetUserId,
        activeDeviceCount: deviceBundles.length,
      });
      if (targetUserId !== this.userId && deviceBundles.length === 0) {
        missingUsers.push(targetUserId);
        continue;
      }

      for (const devInfo of deviceBundles) {
        if (
          devInfo.userId === this.userId &&
          devInfo.deviceId === senderDeviceId
        ) {
          envelopes.push(
            await this.encryptSelfEnvelope(senderDeviceId, payloadJson)
          );
          continue;
        }

        const address = new SignalProtocolAddress(
          devInfo.userId,
          devInfo.deviceId
        );
        const cipher = new SessionCipher(this.store, address);
        const hasSession = await cipher.hasOpenSession();

        if (!hasSession) {
          const freshBundles = await this.api.getUserPreKeyBundles(
            devInfo.userId,
            devInfo.deviceId,
            true
          );
          const bundleToUse = freshBundles[0] ?? devInfo;
          console.info('[E2EE] Establishing X3DH session', {
            correlationId: cid,
            targetUserId: devInfo.userId,
            targetDeviceId: devInfo.deviceId,
            hasOneTimePreKey: Boolean(bundleToUse.oneTimePreKey),
          });
          await this.ensureSessionForBundle(bundleToUse);
        }

        const encrypted = await cipher.encrypt(plaintextBuffer);
        if (!encrypted.body) {
          throw new Error('Signal encryption produced empty ciphertext');
        }
        envelopes.push({
          recipientUserId: devInfo.userId,
          recipientDeviceId: devInfo.deviceId,
          type: encrypted.type,
          body: binaryStringToBase64(encrypted.body),
        });
        if (targetUserId !== this.userId) {
          recipientDeviceCount += 1;
        }
      }
    }

    if (
      recipientUserIds.some((id) => id !== this.userId) &&
      recipientDeviceCount === 0
    ) {
      console.warn('[E2EE] No active encryption devices for recipients', {
        correlationId: cid,
        senderUserId: this.userId,
        missingUsers,
      });
      throw new Error(
        'No active encryption devices registered for recipients. Ask them to open Callink to initialize encryption.'
      );
    }

    if (envelopes.length === 0) {
      throw new Error(
        'No active encryption devices registered for recipients.'
      );
    }

    return { senderDeviceId, envelopes };
  }

  async encryptGroupPayload(
    conversationId: string,
    memberUserIds: string[],
    innerPayload: E2eePlaintextPayload
  ): Promise<{
    senderDeviceId: number;
    envelopes: EncryptedEnvelope[];
    distributionEnvelopes: EncryptedEnvelope[] | null;
  }> {
    const crypto = ensureE2eeRuntime();
    const senderDeviceId = await this.ensureInitialized();
    let senderKey = await this.store.getLatestGroupSenderKey(
      conversationId,
      this.userId
    );
    let distributionEnvelopes: EncryptedEnvelope[] | null = null;

    if (!senderKey) {
      const rawKey = crypto.getRandomValues(new Uint8Array(32));
      const senderKeyId = `${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;
      senderKey = {
        senderKeyId,
        keyBase64: arrayBufferToBase64(rawKey.buffer),
        createdAt: new Date().toISOString(),
      };
      await this.store.setGroupSenderKey(
        conversationId,
        this.userId,
        senderKey
      );

      const distResult = await this.encryptPairwisePayload(memberUserIds, {
        kind: 'sender_key_distribution',
        conversationId,
        senderKeyId: senderKey.senderKeyId,
        keyBase64: senderKey.keyBase64,
        sentAt: new Date().toISOString(),
      });
      distributionEnvelopes = distResult.envelopes;
    }

    const { ciphertext, iv } = encryptAesGcm(
      new Uint8Array(utf8ToArrayBuffer(JSON.stringify(innerPayload))),
      new Uint8Array(base64ToArrayBuffer(senderKey.keyBase64))
    );

    const groupEnvelopeBody = JSON.stringify({
      kind: 'group_ciphertext',
      conversationId,
      senderKeyId: senderKey.senderKeyId,
      ivBase64: arrayBufferToBase64(new Uint8Array(iv).buffer),
      ciphertextBase64: arrayBufferToBase64(new Uint8Array(ciphertext).buffer),
    });

    const uniqueUsers = Array.from(
      new Set([...memberUserIds, this.userId])
    );
    const envelopes: EncryptedEnvelope[] = [];
    for (const uid of uniqueUsers) {
      const bundles = await this.api.getUserPreKeyBundles(
        uid,
        undefined,
        false
      );
      for (const bundle of bundles) {
        envelopes.push({
          recipientUserId: bundle.userId,
          recipientDeviceId: bundle.deviceId,
          type: GROUP_ENVELOPE_TYPE,
          body: groupEnvelopeBody,
        });
      }
    }

    return { senderDeviceId, envelopes, distributionEnvelopes };
  }

  async rotateGroupSenderKey(conversationId: string): Promise<void> {
    await this.store.clearOutgoingGroupSenderKey(
      conversationId,
      this.userId
    );
  }

  async decryptEnvelopes(
    senderUserId: string,
    senderDeviceId: number | null | undefined,
    envelopes: EncryptedEnvelope[],
    messageId?: string
  ): Promise<E2eePlaintextPayload> {
    if (messageId) {
      const cached = await this.store.getCachedPlaintext(messageId);
      if (cached) {
        return JSON.parse(cached) as E2eePlaintextPayload;
      }
    }

    const myDeviceId = await this.ensureInitialized();
    const myEnv =
      envelopes.find(
        (e) =>
          e.recipientUserId === this.userId &&
          e.recipientDeviceId === myDeviceId
      ) ?? envelopes.find((e) => e.recipientUserId === this.userId);

    if (!myEnv) {
      throw new Error('No encrypted envelope addressed to this device');
    }

    if (myEnv.type === SELF_ENVELOPE_TYPE) {
      const parsed = await this.decryptSelfEnvelope(myEnv.body);
      if (messageId) {
        await this.store.setCachedPlaintext(
          messageId,
          JSON.stringify(parsed)
        );
      }
      return parsed;
    }

    if (myEnv.type === GROUP_ENVELOPE_TYPE) {
      const groupPayload = JSON.parse(myEnv.body) as {
        kind: 'group_ciphertext';
        conversationId: string;
        senderKeyId: string;
        ivBase64: string;
        ciphertextBase64: string;
      };
      const senderKey = await this.store.getGroupSenderKeyById(
        groupPayload.conversationId,
        senderUserId,
        groupPayload.senderKeyId
      );
      if (!senderKey) {
        throw new Error('Missing group sender key for this message');
      }
      const plain = await decryptMediaArrayBuffer(
        base64ToArrayBuffer(groupPayload.ciphertextBase64),
        senderKey.keyBase64,
        groupPayload.ivBase64
      );
      const parsed = JSON.parse(
        arrayBufferToUtf8(plain)
      ) as E2eePlaintextPayload;
      if (messageId) {
        await this.store.setCachedPlaintext(
          messageId,
          JSON.stringify(parsed)
        );
      }
      return parsed;
    }

    if (!senderDeviceId) {
      throw new Error('Missing sender device ID for Signal decryption');
    }

    const address = new SignalProtocolAddress(senderUserId, senderDeviceId);
    const cipher = new SessionCipher(this.store, address);
    const binaryBody = base64ToBinaryString(myEnv.body);

    let plainBuffer: ArrayBuffer;
    if (myEnv.type === 3) {
      plainBuffer = await cipher.decryptPreKeyWhisperMessage(
        binaryBody,
        'binary'
      );
    } else {
      plainBuffer = await cipher.decryptWhisperMessage(binaryBody, 'binary');
    }

    const parsed = JSON.parse(
      arrayBufferToUtf8(plainBuffer)
    ) as E2eePlaintextPayload;
    if (parsed.kind === 'sender_key_distribution') {
      await this.store.setGroupSenderKey(parsed.conversationId, senderUserId, {
        senderKeyId: parsed.senderKeyId,
        keyBase64: parsed.keyBase64,
        createdAt: parsed.sentAt,
      });
    }
    if (messageId) {
      await this.store.setCachedPlaintext(
        messageId,
        JSON.stringify(parsed)
      );
    }
    return parsed;
  }

  async computeSafetyNumberForUser(
    remoteUserId: string
  ): Promise<string | null> {
    await this.ensureInitialized();
    const myIdentity = await this.store.getIdentityKeyPair();
    if (!myIdentity) return null;

    const bundles = await this.api.getUserPreKeyBundles(
      remoteUserId,
      undefined,
      false
    );
    const primary = bundles[0];
    if (!primary) return null;

    const generator = new FingerprintGenerator(5200);
    return generator.createFor(
      this.userId,
      myIdentity.pubKey,
      remoteUserId,
      base64ToArrayBuffer(primary.identityKey)
    );
  }

  async encryptAttachmentBytes(buffer: ArrayBuffer) {
    return encryptMediaBytes(buffer);
  }
}
