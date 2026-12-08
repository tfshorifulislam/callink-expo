import { io, type Socket } from 'socket.io-client';

import { SOCKET_URL } from '@/constants/api';
import type { Message, MessageStatus } from '@/types/chat';
import { apiRequest } from './api/client';

export const SOCKET_EVENTS = {
  CONVERSATION_JOIN: 'conversation:join',
  CONVERSATION_LEAVE: 'conversation:leave',
  CONVERSATION_READ: 'conversation:read',
  CONVERSATION_DELETED: 'conversation:deleted',
  CONVERSATION_REQUEST_UPDATED: 'conversation:request_updated',
  CONVERSATION_MUTE_UPDATED: 'conversation:mute_updated',
  CONVERSATION_ARCHIVE_UPDATED: 'conversation:archive_updated',
  GROUP_JOIN: 'group:join',
  GROUP_LEAVE: 'group:leave',
  GROUP_UPDATED: 'group:updated',
  GROUP_MEMBER_REMOVED: 'group:member_removed',
  MESSAGE_NEW: 'message:new',
  MESSAGE_UPDATED: 'message:updated',
  MESSAGE_DELETED: 'message:deleted',
  MESSAGE_STATUS: 'message:status',
  STATUS_REACTION_UPDATED: 'status:reaction:updated',
  TYPING_START: 'typing:start',
  TYPING_STOP: 'typing:stop',
  USER_ONLINE: 'user:online',
  USER_OFFLINE: 'user:offline',
  CALL_INITIATE: 'call:initiate',
  CALL_INCOMING: 'call:incoming',
  CALL_RINGING: 'call:ringing',
  CALL_ACCEPT: 'call:accept',
  CALL_ACCEPTED: 'call:accepted',
  CALL_REJECT: 'call:reject',
  CALL_REJECTED: 'call:rejected',
  CALL_CANCEL: 'call:cancel',
  CALL_CANCELLED: 'call:cancelled',
  CALL_BUSY: 'call:busy',
  CALL_END: 'call:end',
  CALL_ENDED: 'call:ended',
  CALL_CONNECTED: 'call:connected',
  CALL_PARTICIPANT_DISCONNECTED: 'call:participant-disconnected',
  GROUP_CALL_START: 'group-call:start',
  GROUP_CALL_INCOMING: 'group-call:incoming',
  GROUP_CALL_JOIN: 'group-call:join',
  GROUP_CALL_LEAVE: 'group-call:leave',
  GROUP_CALL_END: 'group-call:end',
  GROUP_CALL_PARTICIPANT_JOINED: 'group-call:participant-joined',
  GROUP_CALL_PARTICIPANT_LEFT: 'group-call:participant-left',
  GROUP_CALL_PARTICIPANT_UPDATE: 'group-call:participant-update',
} as const;

let socketInstance: Socket | null = null;
let connectPromise: Promise<Socket | null> | null = null;

export function getSocket(): Socket | null {
  return socketInstance;
}

export async function connectMobileSocket(): Promise<Socket | null> {
  if (socketInstance?.connected) {
    return socketInstance;
  }
  if (connectPromise) {
    return connectPromise;
  }

  connectPromise = (async () => {
    try {
      const res = await apiRequest<{
        success: boolean;
        data: { token: string };
      }>('/auth/socket-token', { method: 'GET' });
      const socketToken = res.data.token;

      if (!socketInstance) {
        socketInstance = io(SOCKET_URL, {
          autoConnect: false,
          transports: ['websocket', 'polling'],
          auth: { token: socketToken },
        });
      } else {
        socketInstance.auth = { token: socketToken };
      }

      if (!socketInstance.connected) {
        socketInstance.connect();
      }
      return socketInstance;
    } catch (err) {
      console.warn('[CallinkSocket] Failed to connect socket', err);
      return null;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
}

export function disconnectMobileSocket(): void {
  if (socketInstance) {
    socketInstance.auth = {};
    socketInstance.disconnect();
    socketInstance = null;
  }
}

export function joinConversationRoom(conversationId: string): void {
  if (socketInstance?.connected) {
    socketInstance.emit(SOCKET_EVENTS.CONVERSATION_JOIN, { conversationId });
  }
}

export function leaveConversationRoom(conversationId: string): void {
  if (socketInstance?.connected) {
    socketInstance.emit(SOCKET_EVENTS.CONVERSATION_LEAVE, { conversationId });
  }
}

export function emitTyping(conversationId: string, isTyping: boolean): void {
  if (!socketInstance?.connected) return;
  socketInstance.emit(
    isTyping ? SOCKET_EVENTS.TYPING_START : SOCKET_EVENTS.TYPING_STOP,
    { conversationId }
  );
}

export type SocketAck<T = unknown> = {
  ok: boolean;
  data?: T;
  error?: string;
};

export function emitWithAck<T = unknown>(
  event: string,
  payload: unknown,
  timeoutMs = 20_000
): Promise<SocketAck<T>> {
  const socket = socketInstance;

  if (!socket?.connected) {
    return Promise.resolve({ ok: false, error: 'Socket not connected' });
  }

  return new Promise<SocketAck<T>>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, error: 'Request timed out' });
    }, timeoutMs);

    socket.emit(event, payload, (response?: SocketAck<T>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(response ?? { ok: false, error: 'Empty response' });
    });
  });
}

export function emitSocketEvent(event: string, payload?: unknown): void {
  if (!socketInstance?.connected) return;
  socketInstance.emit(event, payload);
}

export type SocketMessageNewHandler = (message: Message) => void;
export type SocketMessageStatusHandler = (payload: {
  messageId: string;
  conversationId: string;
  status: MessageStatus;
}) => void;
