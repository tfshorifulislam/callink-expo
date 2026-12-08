export type CallType = 'audio' | 'video';

export type CallStatus =
  | 'ringing'
  | 'accepted'
  | 'completed'
  | 'missed'
  | 'rejected'
  | 'cancelled'
  | 'failed'
  | 'busy';

export type CallParticipantProfile = {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
};

export type CallRecord = {
  id: string;
  conversationId: string;
  callerId: string;
  receiverId: string | null;
  callType: CallType;
  status: CallStatus;
  isGroup?: boolean;
  startedAt: string | null;
  endedAt: string | null;
  durationSeconds: number;
  createdAt: string;
  caller?: CallParticipantProfile;
  receiver?: CallParticipantProfile;
};

export type GroupCallConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected';

export type GroupCallParticipantInfo = {
  userId: string;
  name: string;
  username: string;
  avatarUrl: string | null;
  isMuted: boolean;
  isCameraOff: boolean;
  isSpeaking?: boolean;
  connectionStatus: GroupCallConnectionStatus;
  joinedAt: string;
};

export type ActiveGroupCallSummary = {
  callId: string;
  conversationId: string;
  conversationName: string;
  roomName: string;
  callerId: string;
  callType: CallType;
  startedAt: string;
  participantCount: number;
  participants: GroupCallParticipantInfo[];
};

export type IncomingGroupCall = {
  call: CallRecord;
  summary: ActiveGroupCallSummary;
  caller: GroupCallParticipantInfo;
};

export type CallRoomCredential = {
  token: string;
  livekitUrl: string;
  roomName: string;
};

export type DirectCallUiState =
  | 'idle'
  | 'calling'
  | 'ringing'
  | 'connecting'
  | 'connected'
  | 'ended';

export type GroupCallUiState =
  | 'idle'
  | 'ringing'
  | 'connecting'
  | 'connected'
  | 'ended';
