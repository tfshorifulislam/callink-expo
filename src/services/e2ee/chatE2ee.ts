import { getConversationParticipants } from '@/services/api/conversations.api';
import type {
  Chat,
  EncryptedMediaDescriptor,
  Message,
  SendMessageInput,
} from '@/types/chat';

import type { E2eeManager, E2eePlaintextPayload } from './e2eeManager';

const ENCRYPTION_VERSION = 1;

export async function getRecipientUserIds(
  chat: Chat,
  currentUserId: string
): Promise<string[]> {
  if (chat.type === 'private') {
    const peerId = chat.participant?.id;
    if (!peerId) {
      throw new Error('Missing recipient for this conversation.');
    }
    return [peerId];
  }

  const participants = await getConversationParticipants(chat.id);
  return participants
    .map((participant) => participant.id)
    .filter((id) => id !== currentUserId);
}

type EncryptedSendResult = {
  primary: SendMessageInput;
  distribution: SendMessageInput | null;
};

async function buildEncryptedSend(
  manager: E2eeManager,
  chat: Chat,
  recipients: string[],
  payload: E2eePlaintextPayload,
  options: {
    content: string;
    messageType: SendMessageInput['messageType'];
    replyToId?: string;
    attachmentToken?: string;
  }
): Promise<EncryptedSendResult> {
  if (chat.type === 'private') {
    const enc = await manager.encryptPairwisePayload(recipients, payload);
    return {
      primary: {
        content: options.content,
        messageType: options.messageType,
        replyToId: options.replyToId,
        isEncrypted: true,
        encryptionVersion: ENCRYPTION_VERSION,
        senderDeviceId: enc.senderDeviceId,
        encryptedEnvelopes: enc.envelopes,
        ...(options.attachmentToken
          ? { attachmentToken: options.attachmentToken }
          : {}),
      },
      distribution: null,
    };
  }

  const enc = await manager.encryptGroupPayload(
    chat.id,
    recipients,
    payload
  );

  const distribution =
    enc.distributionEnvelopes && enc.distributionEnvelopes.length > 0
      ? {
          content: '[Encrypted group key]',
          messageType: 'text' as const,
          isEncrypted: true,
          encryptionVersion: ENCRYPTION_VERSION,
          senderDeviceId: enc.senderDeviceId,
          encryptedEnvelopes: enc.distributionEnvelopes,
        }
      : null;

  return {
    primary: {
      content: options.content,
      messageType: options.messageType,
      replyToId: options.replyToId,
      isEncrypted: true,
      encryptionVersion: ENCRYPTION_VERSION,
      senderDeviceId: enc.senderDeviceId,
      encryptedEnvelopes: enc.envelopes,
      ...(options.attachmentToken
        ? { attachmentToken: options.attachmentToken }
        : {}),
    },
    distribution,
  };
}

export async function encryptTextForChat(
  manager: E2eeManager,
  chat: Chat,
  currentUserId: string,
  text: string,
  replyToId?: string
): Promise<EncryptedSendResult> {
  const recipients = await getRecipientUserIds(chat, currentUserId);
  const payload: E2eePlaintextPayload = {
    kind: 'text',
    text,
    replyToId: replyToId ?? null,
    sentAt: new Date().toISOString(),
  };

  return buildEncryptedSend(manager, chat, recipients, payload, {
    content: '[Encrypted message]',
    messageType: 'text',
    replyToId,
  });
}

export async function encryptMediaForChat(
  manager: E2eeManager,
  chat: Chat,
  currentUserId: string,
  media: EncryptedMediaDescriptor,
  options: {
    caption?: string;
    replyToId?: string;
    attachmentToken: string;
    messageType: 'image' | 'file';
  }
): Promise<EncryptedSendResult> {
  const recipients = await getRecipientUserIds(chat, currentUserId);
  const payload: E2eePlaintextPayload = {
    kind: 'media',
    caption: options.caption,
    media,
    sentAt: new Date().toISOString(),
  };

  return buildEncryptedSend(manager, chat, recipients, payload, {
    content: '[Encrypted attachment]',
    messageType: options.messageType,
    replyToId: options.replyToId,
    attachmentToken: options.attachmentToken,
  });
}

export async function decryptMessageForDisplay(
  manager: E2eeManager,
  message: Message
): Promise<Message> {
  if (
    !message.isEncrypted ||
    message.deletedAt ||
    !message.encryptedEnvelopes ||
    message.encryptedEnvelopes.length === 0
  ) {
    return message;
  }

  try {
    const payload = await manager.decryptEnvelopes(
      message.senderId,
      message.senderDeviceId,
      message.encryptedEnvelopes,
      message.id
    );

    if (payload.kind === 'text') {
      return {
        ...message,
        content: payload.text,
        sharedStatus: payload.sharedStatus ?? null,
        decryptionError: null,
        decrypted: true,
      };
    }

    if (payload.kind === 'media') {
      return {
        ...message,
        content: payload.caption ?? '',
        encryptedMedia: payload.media,
        sharedStatus: payload.sharedStatus ?? null,
        decryptionError: null,
        decrypted: true,
      };
    }

    if (payload.kind === 'sender_key_distribution') {
      return {
        ...message,
        content: 'Encrypted group key updated',
        decryptionError: null,
        decrypted: true,
      };
    }

    if (payload.kind === 'call_key_distribution') {
      return {
        ...message,
        content: 'Encrypted call key updated',
        decryptionError: null,
        decrypted: true,
      };
    }

    return { ...message, decrypted: true };
  } catch (err) {
    return {
      ...message,
      content: 'Unable to decrypt message on this device',
      decryptionError:
        err instanceof Error ? err.message : 'Decryption failed',
      decrypted: true,
    };
  }
}

export async function decryptMessagesForDisplay(
  manager: E2eeManager,
  messages: Message[]
): Promise<Message[]> {
  const results = await Promise.all(
    messages.map((message) => decryptMessageForDisplay(manager, message))
  );
  return results;
}
