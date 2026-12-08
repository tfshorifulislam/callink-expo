import type {
  ActiveGroupCallSummary,
  CallRoomCredential,
  CallType,
} from '@/types/calls';

export type CallRoomStageProps = {
  credential: CallRoomCredential;
  callType: CallType;
  variant: 'direct' | 'group';
  currentUserId: string;
  peerName: string;
  peerAvatarUrl?: string | null;
  groupSummary?: ActiveGroupCallSummary | null;
  isHost?: boolean;
  statusText: string;
  elapsedSeconds: number;
  onConnected: () => void;
  onDisconnected: () => void;
  onError: (message: string) => void;
  onLeave: () => void;
  onEndForAll?: () => void;
};
