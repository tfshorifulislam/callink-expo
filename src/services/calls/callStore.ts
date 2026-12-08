import { Platform, Vibration } from 'react-native';
import { create } from 'zustand';

import { getActiveCall, getActiveGroupCalls } from '@/services/api/calls.api';
import {
  connectMobileSocket,
  emitSocketEvent,
  emitWithAck,
  getSocket,
  SOCKET_EVENTS,
} from '@/services/socket';
import type {
  ActiveGroupCallSummary,
  CallParticipantProfile,
  CallRecord,
  CallRoomCredential,
  CallType,
  DirectCallUiState,
  GroupCallParticipantInfo,
  GroupCallUiState,
  IncomingGroupCall,
} from '@/types/calls';

const DIRECT_ENDED_RESET_MS = 2_200;
const GROUP_ENDED_RESET_MS = 1_500;
const INCOMING_VIBRATION_PATTERN = [0, 700, 900];

let durationTimer: ReturnType<typeof setInterval> | null = null;
let resetTimer: ReturnType<typeof setTimeout> | null = null;
let groupDurationTimer: ReturnType<typeof setInterval> | null = null;
let groupResetTimer: ReturnType<typeof setTimeout> | null = null;
let isVibrating = false;
let isEndingDirect = false;
let isEndingGroup = false;

function startVibration() {
  if (Platform.OS === 'web' || isVibrating) return;
  isVibrating = true;
  Vibration.vibrate(INCOMING_VIBRATION_PATTERN, true);
}

function stopVibration() {
  if (!isVibrating) return;
  isVibrating = false;
  Vibration.cancel();
}

function stopDirectTimers() {
  if (durationTimer) {
    clearInterval(durationTimer);
    durationTimer = null;
  }
  if (resetTimer) {
    clearTimeout(resetTimer);
    resetTimer = null;
  }
}

function stopGroupTimers() {
  if (groupDurationTimer) {
    clearInterval(groupDurationTimer);
    groupDurationTimer = null;
  }
  if (groupResetTimer) {
    clearTimeout(groupResetTimer);
    groupResetTimer = null;
  }
}

type StartCallInput = {
  conversationId: string;
  callType: CallType;
  peer: CallParticipantProfile | null;
};

type DirectAcceptedPayload = {
  callId: string;
  conversationId: string;
  call: CallRecord;
  acceptedBy?: string;
  roomName: string;
  token: string;
  livekitUrl: string;
};

type CallStatePayload = {
  callId: string;
  conversationId: string;
  call: CallRecord;
  endedBy?: string;
  rejectedBy?: string;
  cancelledBy?: string;
  reason?: string;
};

type GroupStartAck = {
  call: CallRecord;
  summary: ActiveGroupCallSummary;
  token: string;
  livekitUrl: string;
  roomName: string;
};

type GroupJoinAck = {
  summary: ActiveGroupCallSummary;
  existingParticipants: GroupCallParticipantInfo[];
  self: GroupCallParticipantInfo;
  token: string;
  livekitUrl: string;
  roomName: string;
};

type GroupUpdatePayload = {
  callId: string;
  conversationId: string;
  participant?: GroupCallParticipantInfo;
  summary?: ActiveGroupCallSummary | null;
};

type GroupIncomingPayload = {
  call: CallRecord;
  summary: ActiveGroupCallSummary;
  caller: GroupCallParticipantInfo;
};

type GroupEndPayload = {
  callId: string;
  conversationId: string;
  call?: CallRecord;
  endedBy?: string;
};

type CallStore = {
  userId: string | null;
  directState: DirectCallUiState;
  activeCall: CallRecord | null;
  remotePeer: CallParticipantProfile | null;
  room: CallRoomCredential | null;
  isRecipientRinging: boolean;
  peerDisconnected: boolean;
  directEndReason: string | null;
  directError: string | null;
  elapsedSeconds: number;

  groupState: GroupCallUiState;
  activeGroupCall: ActiveGroupCallSummary | null;
  incomingGroupCall: IncomingGroupCall | null;
  groupRoom: CallRoomCredential | null;
  groupEndReason: string | null;
  groupError: string | null;
  groupElapsedSeconds: number;
  activeGroupCallsByConversation: Record<string, ActiveGroupCallSummary>;

  setUserId: (userId: string | null) => void;
  bindSocketListeners: () => () => void;
  refreshActiveGroupCalls: () => Promise<void>;
  reconcile: () => Promise<void>;

  startCall: (input: StartCallInput) => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  rejectIncomingCall: () => Promise<void>;
  endCall: () => Promise<void>;
  handleRoomConnected: () => void;
  handleRoomDisconnected: () => void;
  handleRoomError: (message: string) => void;
  resetDirect: () => void;

  startGroupCall: (input: StartCallInput) => Promise<void>;
  joinIncomingGroupCall: () => Promise<void>;
  joinGroupCallForConversation: (conversationId: string) => Promise<void>;
  declineIncomingGroupCall: () => void;
  leaveGroupCall: () => Promise<void>;
  endGroupCallForAll: () => Promise<void>;
  handleGroupRoomConnected: () => void;
  handleGroupRoomDisconnected: () => void;
  handleGroupRoomError: (message: string) => void;
  resetGroup: () => void;
};

function upsertGroupSummary(
  map: Record<string, ActiveGroupCallSummary>,
  summary: ActiveGroupCallSummary
): Record<string, ActiveGroupCallSummary> {
  return { ...map, [summary.conversationId]: summary };
}

function removeGroupSummary(
  map: Record<string, ActiveGroupCallSummary>,
  conversationId: string
): Record<string, ActiveGroupCallSummary> {
  if (!(conversationId in map)) return map;
  const next = { ...map };
  delete next[conversationId];
  return next;
}

function endReasonFromCall(call: CallRecord, fallback?: string): string {
  if (call.status === 'missed') return 'No answer';
  if (call.status === 'rejected') return 'Call declined';
  if (call.status === 'cancelled') return 'Call cancelled';
  if (call.status === 'busy') return 'User is busy on another call';
  if (call.status === 'failed') return 'Call failed';
  return fallback ?? 'Call ended';
}

export const useCallStore = create<CallStore>((set, get) => {
  const finishDirect = (reason: string) => {
    isEndingDirect = true;
    stopDirectTimers();
    stopVibration();
    set({
      directState: 'ended',
      directEndReason: reason,
      room: null,
      isRecipientRinging: false,
      peerDisconnected: false,
      elapsedSeconds: get().elapsedSeconds,
    });
    resetTimer = setTimeout(() => {
      get().resetDirect();
    }, DIRECT_ENDED_RESET_MS);
  };

  const finishGroup = (reason: string) => {
    isEndingGroup = true;
    stopGroupTimers();
    stopVibration();
    set({
      groupState: 'ended',
      groupEndReason: reason,
      groupRoom: null,
      incomingGroupCall: null,
      activeGroupCall: null,
    });
    groupResetTimer = setTimeout(() => {
      get().resetGroup();
    }, GROUP_ENDED_RESET_MS);
  };

  const startDirectDuration = () => {
    if (durationTimer) return;
    durationTimer = setInterval(() => {
      set((state) => ({ elapsedSeconds: state.elapsedSeconds + 1 }));
    }, 1_000);
  };

  const startGroupDuration = () => {
    if (groupDurationTimer) return;
    groupDurationTimer = setInterval(() => {
      set((state) => ({ groupElapsedSeconds: state.groupElapsedSeconds + 1 }));
    }, 1_000);
  };

  return {
    userId: null,
    directState: 'idle',
    activeCall: null,
    remotePeer: null,
    room: null,
    isRecipientRinging: false,
    peerDisconnected: false,
    directEndReason: null,
    directError: null,
    elapsedSeconds: 0,

    groupState: 'idle',
    activeGroupCall: null,
    incomingGroupCall: null,
    groupRoom: null,
    groupEndReason: null,
    groupError: null,
    groupElapsedSeconds: 0,
    activeGroupCallsByConversation: {},

    setUserId: (userId) => {
      if (get().userId === userId) return;
      stopDirectTimers();
      stopGroupTimers();
      stopVibration();
      isEndingDirect = false;
      isEndingGroup = false;
      set({
        userId,
        directState: 'idle',
        activeCall: null,
        remotePeer: null,
        room: null,
        isRecipientRinging: false,
        peerDisconnected: false,
        directEndReason: null,
        directError: null,
        elapsedSeconds: 0,
        groupState: 'idle',
        activeGroupCall: null,
        incomingGroupCall: null,
        groupRoom: null,
        groupEndReason: null,
        groupError: null,
        groupElapsedSeconds: 0,
        activeGroupCallsByConversation: {},
      });
    },

    bindSocketListeners: () => {
      const socket = getSocket();
      if (!socket) return () => {};

      const onIncoming = (payload: {
        call: CallRecord;
        caller: CallParticipantProfile;
      }) => {
        const state = get();
        if (
          state.directState !== 'idle' ||
          state.groupState !== 'idle' ||
          !payload?.call
        ) {
          emitSocketEvent(SOCKET_EVENTS.CALL_BUSY, {
            callId: payload?.call?.id,
          });
          return;
        }
        isEndingDirect = false;
        stopDirectTimers();
        set({
          directState: 'ringing',
          activeCall: payload.call,
          remotePeer: payload.caller ?? payload.call.caller ?? null,
          room: null,
          isRecipientRinging: false,
          peerDisconnected: false,
          directEndReason: null,
          directError: null,
          elapsedSeconds: 0,
        });
        startVibration();
        emitSocketEvent(SOCKET_EVENTS.CALL_RINGING, {
          callId: payload.call.id,
        });
      };

      const onRinging = (payload: { callId: string }) => {
        if (get().activeCall?.id !== payload?.callId) return;
        set({ isRecipientRinging: true });
      };

      const onAccepted = (payload: DirectAcceptedPayload) => {
        if (!payload?.call) return;
        const state = get();
        if (
          state.directState !== 'calling' &&
          state.directState !== 'connecting'
        ) {
          return;
        }
        if (state.activeCall && state.activeCall.id !== payload.callId) return;
        isEndingDirect = false;
        if (!payload.token || !payload.livekitUrl) {
          finishDirect('Unable to join call');
          return;
        }
        set({
          directState: 'connecting',
          activeCall: payload.call,
          remotePeer: payload.call.receiver ?? get().remotePeer,
          room: {
            token: payload.token,
            livekitUrl: payload.livekitUrl,
            roomName: payload.roomName,
          },
        });
      };

      const onRejected = (payload: CallStatePayload) => {
        if (get().activeCall && get().activeCall?.id !== payload.callId) return;
        finishDirect('Call declined');
      };

      const onCancelled = (payload: CallStatePayload) => {
        if (get().activeCall && get().activeCall?.id !== payload.callId) return;
        finishDirect('Call cancelled');
      };

      const onBusy = (payload: CallStatePayload) => {
        if (get().activeCall && get().activeCall?.id !== payload.callId) return;
        finishDirect('User is busy on another call');
      };

      const onEnded = (payload: CallStatePayload) => {
        const reason =
          payload?.reason === 'no_answer'
            ? 'No answer'
            : payload?.call
              ? endReasonFromCall(payload.call)
              : 'Call ended';
        if (get().directState === 'idle') return;
        if (get().activeCall && get().activeCall?.id !== payload.callId) return;
        finishDirect(reason);
      };

      const onParticipantDisconnected = (payload: {
        callId: string;
        userId: string;
      }) => {
        if (get().activeCall?.id !== payload?.callId) return;
        set({ peerDisconnected: true });
      };

      const onGroupIncoming = (payload: GroupIncomingPayload) => {
        if (!payload?.summary) return;
        const state = get();
        set((current) => ({
          activeGroupCallsByConversation: upsertGroupSummary(
            current.activeGroupCallsByConversation,
            payload.summary
          ),
        }));
        if (state.groupState !== 'idle' || state.directState !== 'idle') return;
        isEndingGroup = false;
        stopGroupTimers();
        set({
          groupState: 'ringing',
          incomingGroupCall: payload,
          groupEndReason: null,
          groupError: null,
          groupElapsedSeconds: 0,
          groupRoom: null,
        });
        startVibration();
      };

      const onGroupParticipantUpdate = (payload: GroupUpdatePayload) => {
        if (!payload?.conversationId) return;
        if (payload.summary) {
          set((current) => ({
            activeGroupCallsByConversation: upsertGroupSummary(
              current.activeGroupCallsByConversation,
              payload.summary!
            ),
            activeGroupCall:
              current.activeGroupCall?.callId === payload.callId
                ? payload.summary!
                : current.activeGroupCall,
          }));
        } else {
          set((current) => ({
            activeGroupCallsByConversation: removeGroupSummary(
              current.activeGroupCallsByConversation,
              payload.conversationId
            ),
            activeGroupCall:
              current.activeGroupCall?.callId === payload.callId
                ? null
                : current.activeGroupCall,
          }));
        }
      };

      const onGroupParticipantLeft = (payload: GroupUpdatePayload) => {
        onGroupParticipantUpdate(payload);
      };

      const onGroupEnd = (payload: GroupEndPayload) => {
        if (!payload?.conversationId) return;
        set((current) => ({
          activeGroupCallsByConversation: removeGroupSummary(
            current.activeGroupCallsByConversation,
            payload.conversationId
          ),
        }));
        const state = get();
        if (state.groupState === 'idle') return;
        if (
          state.activeGroupCall &&
          state.activeGroupCall.callId !== payload.callId
        ) {
          return;
        }
        if (
          state.incomingGroupCall &&
          state.incomingGroupCall.summary.callId !== payload.callId
        ) {
          return;
        }
        finishGroup('Group call ended');
      };

      socket.on(SOCKET_EVENTS.CALL_INCOMING, onIncoming);
      socket.on(SOCKET_EVENTS.CALL_RINGING, onRinging);
      socket.on(SOCKET_EVENTS.CALL_ACCEPTED, onAccepted);
      socket.on(SOCKET_EVENTS.CALL_REJECTED, onRejected);
      socket.on(SOCKET_EVENTS.CALL_CANCELLED, onCancelled);
      socket.on(SOCKET_EVENTS.CALL_BUSY, onBusy);
      socket.on(SOCKET_EVENTS.CALL_ENDED, onEnded);
      socket.on(
        SOCKET_EVENTS.CALL_PARTICIPANT_DISCONNECTED,
        onParticipantDisconnected
      );
      socket.on(SOCKET_EVENTS.GROUP_CALL_INCOMING, onGroupIncoming);
      socket.on(
        SOCKET_EVENTS.GROUP_CALL_PARTICIPANT_UPDATE,
        onGroupParticipantUpdate
      );
      socket.on(
        SOCKET_EVENTS.GROUP_CALL_PARTICIPANT_LEFT,
        onGroupParticipantLeft
      );
      socket.on(SOCKET_EVENTS.GROUP_CALL_END, onGroupEnd);

      const onConnect = () => {
        void get().refreshActiveGroupCalls();
        void get().reconcile();
      };
      socket.on('connect', onConnect);

      return () => {
        socket.off(SOCKET_EVENTS.CALL_INCOMING, onIncoming);
        socket.off(SOCKET_EVENTS.CALL_RINGING, onRinging);
        socket.off(SOCKET_EVENTS.CALL_ACCEPTED, onAccepted);
        socket.off(SOCKET_EVENTS.CALL_REJECTED, onRejected);
        socket.off(SOCKET_EVENTS.CALL_CANCELLED, onCancelled);
        socket.off(SOCKET_EVENTS.CALL_BUSY, onBusy);
        socket.off(SOCKET_EVENTS.CALL_ENDED, onEnded);
        socket.off(
          SOCKET_EVENTS.CALL_PARTICIPANT_DISCONNECTED,
          onParticipantDisconnected
        );
        socket.off(SOCKET_EVENTS.GROUP_CALL_INCOMING, onGroupIncoming);
        socket.off(
          SOCKET_EVENTS.GROUP_CALL_PARTICIPANT_UPDATE,
          onGroupParticipantUpdate
        );
        socket.off(
          SOCKET_EVENTS.GROUP_CALL_PARTICIPANT_LEFT,
          onGroupParticipantLeft
        );
        socket.off(SOCKET_EVENTS.GROUP_CALL_END, onGroupEnd);
        socket.off('connect', onConnect);
      };
    },

    refreshActiveGroupCalls: async () => {
      try {
        const summaries = await getActiveGroupCalls();
        const map: Record<string, ActiveGroupCallSummary> = {};
        for (const summary of summaries) {
          map[summary.conversationId] = summary;
        }
        set({ activeGroupCallsByConversation: map });
      } catch {
        // Non-fatal; socket events keep the map fresh.
      }
    },

    startCall: async ({ conversationId, callType, peer }) => {
      const state = get();
      if (state.directState !== 'idle' || state.groupState !== 'idle') return;
      isEndingDirect = false;
      stopDirectTimers();
      set({
        directState: 'calling',
        activeCall: null,
        remotePeer: peer,
        room: null,
        isRecipientRinging: false,
        peerDisconnected: false,
        directEndReason: null,
        directError: null,
        elapsedSeconds: 0,
      });

      const ack = await emitWithAck<CallRecord>(SOCKET_EVENTS.CALL_INITIATE, {
        conversationId,
        callType,
      });

      if (!ack.ok) {
        finishDirect(ack.error || 'Unable to start call');
        return;
      }

      if (ack.data) {
        set({
          activeCall: ack.data,
          remotePeer: ack.data.receiver ?? peer,
        });
      }
    },

    acceptIncomingCall: async () => {
      const call = get().activeCall;
      if (!call || get().directState !== 'ringing') return;
      isEndingDirect = false;
      stopVibration();
      set({ directState: 'connecting', directError: null });

      const ack = await emitWithAck<{
        call: CallRecord;
        roomName: string;
        token: string;
        livekitUrl: string;
      }>(SOCKET_EVENTS.CALL_ACCEPT, { callId: call.id });

      if (!ack.ok || !ack.data) {
        emitSocketEvent(SOCKET_EVENTS.CALL_END, {
          callId: call.id,
          reason: 'failed',
        });
        finishDirect(ack.error || 'Unable to join call');
        return;
      }

      if (!ack.data.token || !ack.data.livekitUrl) {
        finishDirect('Unable to join call');
        return;
      }

      set({
        activeCall: ack.data.call ?? call,
        room: {
          token: ack.data.token,
          livekitUrl: ack.data.livekitUrl,
          roomName: ack.data.roomName,
        },
      });
    },

    rejectIncomingCall: async () => {
      const call = get().activeCall;
      if (!call) return;
      stopVibration();
      await emitWithAck(SOCKET_EVENTS.CALL_REJECT, { callId: call.id });
      finishDirect('Call declined');
    },

    endCall: async () => {
      const state = get();
      const call = state.activeCall;

      if (state.directState === 'ended') {
        get().resetDirect();
        return;
      }
      if (!call) {
        finishDirect('Call ended');
        return;
      }

      if (state.directState === 'calling') {
        await emitWithAck(SOCKET_EVENTS.CALL_CANCEL, { callId: call.id });
        finishDirect('Call cancelled');
        return;
      }

      if (state.directState === 'ringing') {
        await emitWithAck(SOCKET_EVENTS.CALL_REJECT, { callId: call.id });
        finishDirect('Call declined');
        return;
      }

      await emitWithAck(SOCKET_EVENTS.CALL_END, {
        callId: call.id,
        reason: 'completed',
      });
      finishDirect('Call ended');
    },

    handleRoomConnected: () => {
      if (get().directState === 'idle' || get().directState === 'ended') return;
      const wasConnected = get().directState === 'connected';
      set({ directState: 'connected', directError: null });
      const callId = get().activeCall?.id;
      if (!wasConnected && callId) {
        emitSocketEvent(SOCKET_EVENTS.CALL_CONNECTED, { callId });
      }
      startDirectDuration();
    },

    handleRoomDisconnected: () => {
      if (isEndingDirect) {
        isEndingDirect = false;
        return;
      }
      const state = get().directState;
      if (state !== 'connecting' && state !== 'connected') return;
      const call = get().activeCall;
      if (call) {
        emitSocketEvent(SOCKET_EVENTS.CALL_END, {
          callId: call.id,
          reason: 'completed',
        });
      }
      finishDirect('Call ended');
    },

    handleRoomError: (message) => {
      set({ directError: message });
    },

    resetDirect: () => {
      stopDirectTimers();
      stopVibration();
      isEndingDirect = false;
      set({
        directState: 'idle',
        activeCall: null,
        remotePeer: null,
        room: null,
        isRecipientRinging: false,
        peerDisconnected: false,
        directEndReason: null,
        directError: null,
        elapsedSeconds: 0,
      });
    },

    startGroupCall: async ({ conversationId, callType }) => {
      const state = get();
      if (state.groupState !== 'idle' || state.directState !== 'idle') return;
      isEndingGroup = false;
      stopGroupTimers();
      set({
        groupState: 'connecting',
        groupRoom: null,
        incomingGroupCall: null,
        groupEndReason: null,
        groupError: null,
        groupElapsedSeconds: 0,
      });

      const ack = await emitWithAck<GroupStartAck>(
        SOCKET_EVENTS.GROUP_CALL_START,
        { conversationId, callType }
      );

      if (!ack.ok || !ack.data) {
        set({
          groupState: 'ended',
          groupEndReason: ack.error || 'Unable to start call',
        });
        return;
      }

      set((current) => ({
        groupState: 'connecting',
        activeGroupCall: ack.data!.summary,
        groupRoom: {
          token: ack.data!.token,
          livekitUrl: ack.data!.livekitUrl,
          roomName: ack.data!.roomName,
        },
        activeGroupCallsByConversation: upsertGroupSummary(
          current.activeGroupCallsByConversation,
          ack.data!.summary
        ),
      }));
    },

    joinIncomingGroupCall: async () => {
      const incoming = get().incomingGroupCall;
      if (!incoming) return;
      stopVibration();
      await get().joinGroupCallForConversation(incoming.summary.conversationId);
    },

    joinGroupCallForConversation: async (conversationId) => {
      const state = get();
      if (state.groupState !== 'idle' || state.directState !== 'idle') {
        if (state.groupState === 'ringing') {
          // allowed below
        } else {
          return;
        }
      }
      isEndingGroup = false;
      stopGroupTimers();
      set({
        groupState: 'connecting',
        groupRoom: null,
        incomingGroupCall: null,
        groupEndReason: null,
        groupError: null,
        groupElapsedSeconds: 0,
      });

      const ack = await emitWithAck<GroupJoinAck>(
        SOCKET_EVENTS.GROUP_CALL_JOIN,
        { conversationId }
      );

      if (!ack.ok || !ack.data) {
        set({
          groupState: 'ended',
          groupEndReason: ack.error || 'Unable to join call',
        });
        return;
      }

      set((current) => ({
        groupState: 'connecting',
        activeGroupCall: ack.data!.summary,
        groupRoom: {
          token: ack.data!.token,
          livekitUrl: ack.data!.livekitUrl,
          roomName: ack.data!.roomName,
        },
        activeGroupCallsByConversation: upsertGroupSummary(
          current.activeGroupCallsByConversation,
          ack.data!.summary
        ),
      }));
    },

    declineIncomingGroupCall: () => {
      stopVibration();
      set({
        groupState: 'idle',
        incomingGroupCall: null,
        groupEndReason: null,
        groupError: null,
      });
    },

    leaveGroupCall: async () => {
      const call = get().activeGroupCall;
      if (!call) {
        get().resetGroup();
        return;
      }
      stopVibration();
      await emitWithAck(SOCKET_EVENTS.GROUP_CALL_LEAVE, {
        callId: call.callId,
      });
      finishGroup('Left group call');
    },

    endGroupCallForAll: async () => {
      const call = get().activeGroupCall;
      if (!call) return;
      const ack = await emitWithAck(SOCKET_EVENTS.GROUP_CALL_END, {
        callId: call.callId,
      });
      if (!ack.ok) {
        set({ groupError: ack.error || 'Only the host can end the call' });
        return;
      }
      finishGroup('Group call ended');
    },

    handleGroupRoomConnected: () => {
      if (get().groupState === 'idle' || get().groupState === 'ended') return;
      set({ groupState: 'connected', groupError: null });
      startGroupDuration();
      const call = get().activeGroupCall;
      if (call) {
        emitSocketEvent(SOCKET_EVENTS.GROUP_CALL_PARTICIPANT_UPDATE, {
          callId: call.callId,
          connectionStatus: 'connected',
        });
      }
    },

    handleGroupRoomDisconnected: () => {
      if (isEndingGroup) {
        isEndingGroup = false;
        return;
      }
      const state = get().groupState;
      if (state !== 'connecting' && state !== 'connected') return;
      finishGroup('Disconnected from group call');
    },

    handleGroupRoomError: (message) => {
      set({ groupError: message });
    },

    resetGroup: () => {
      stopGroupTimers();
      stopVibration();
      isEndingGroup = false;
      set({
        groupState: 'idle',
        activeGroupCall: null,
        incomingGroupCall: null,
        groupRoom: null,
        groupEndReason: null,
        groupError: null,
        groupElapsedSeconds: 0,
      });
    },

    // Internal reconciliation on socket reconnect.
    reconcile: async () => {
      try {
        const active = await getActiveCall();
        const state = get();
        if (
          !active &&
          (state.directState === 'calling' || state.directState === 'ringing')
        ) {
          finishDirect('No answer');
        }
      } catch {
        // Ignore; the next socket reconnect will retry.
      }
    },
  };
});

export function useActiveGroupCallForConversation(
  conversationId: string
): ActiveGroupCallSummary | null {
  return useCallStore(
    (state) => state.activeGroupCallsByConversation[conversationId] ?? null
  );
}

export { connectMobileSocket };
