export type PublicUser = {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
  bio: string;
  online: boolean;
  lastSeen: string | null;
  isBlocked?: boolean;
  blockedByMe?: boolean;
};

export type UserPrivacySettings = {
  showLastSeen: boolean;
  showOnlineStatus: boolean;
  showReadReceipts: boolean;
  soundsEnabled: boolean;
  desktopNotifications: boolean;
  previewText: boolean;
};

export type UserProfile = PublicUser & {
  email: string;
  createdAt: string;
  settings?: UserPrivacySettings;
};

export type ConversationRole = 'admin' | 'member';

export type ConversationParticipant = {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
  role: ConversationRole;
  online: boolean;
  lastSeen: string | null;
  joinedAt: string;
  lastReadAt: string | null;
};

export type ChatParticipant = {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
  online: boolean;
  lastSeen: string | null;
};

export type MessageRequestStatus = 'pending' | 'accepted' | 'rejected';
export type RelationshipStatus = 'pending' | 'accepted' | 'blocked';

export type Chat = {
  id: string;
  type: 'private' | 'group';
  name: string;
  username: string;
  avatar: string | null;
  description: string;
  createdBy: string | null;
  memberCount: number;
  currentUserRole: ConversationRole | null;
  relationshipStatus?: RelationshipStatus;
  blockedBy?: string | null;
  requestStatus?: MessageRequestStatus;
  requestInitiatorId?: string | null;
  requestMessageCount?: number;
  requestCharCount?: number;
  lastMessage: string;
  lastMessageAt: string | null;
  unreadCount: number;
  online: boolean;
  pinned: boolean;
  muted?: boolean;
  archived?: boolean;
  disappearingTtlSeconds?: number | null;
  participant: ChatParticipant | null;
  createdAt: string;
  updatedAt: string;
};

export type MessageStatus = 'sending' | 'sent' | 'delivered' | 'read';
export type MessageContentType = 'text' | 'image' | 'file' | 'voice' | 'system';

export type MessageReactionSummary = {
  emoji: string;
  count: number;
  userIds: string[];
  reactedByMe: boolean;
};

export type EncryptedEnvelope = {
  recipientUserId: string;
  recipientDeviceId: number;
  type: number;
  body: string;
};

export type SharedStatusMetadata = {
  statusId: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
};

export type EncryptedMediaDescriptor = {
  keyBase64: string;
  ivBase64: string;
  sha256Base64: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  durationMs?: number;
  waveform?: number[];
};

export type Message = {
  id: string;
  clientKey?: string;
  conversationId: string;
  senderId: string;
  replyToId: string | null;
  content: string;
  messageType: MessageContentType;
  isEncrypted?: boolean;
  encryptionVersion?: number | null;
  senderDeviceId?: number | null;
  encryptedEnvelopes?: EncryptedEnvelope[] | null;
  decryptionError?: string | null;
  decrypted?: boolean;
  reactions?: MessageReactionSummary[];
  isPinned?: boolean;
  pinnedBy?: string | null;
  pinnedAt?: string | null;
  isStarred?: boolean;
  forwardedFromId?: string | null;
  isForwarded?: boolean;
  sharedStatus?: SharedStatusMetadata | null;
  expiresAt?: string | null;
  localAudioUrl?: string;
  localPreviewUrl?: string;
  encryptedMedia?: EncryptedMediaDescriptor | null;
  attachment?: {
    id: string;
    fileName: string;
    mimeType: string;
    byteSize: number;
    url: string;
  } | null;
  voice?: {
    id: string;
    mimeType: string;
    durationMs: number;
    byteSize: number;
    waveform?: number[];
    url: string;
  } | null;
  status: MessageStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type PaginationMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type SendMessageInput = {
  content: string;
  messageType?: MessageContentType;
  replyToId?: string;
  isEncrypted?: boolean;
  encryptionVersion?: number;
  senderDeviceId?: number;
  encryptedEnvelopes?: EncryptedEnvelope[];
  attachmentToken?: string;
};

export type StatusType = 'text' | 'image' | 'video';

export type StatusAuthor = {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
};

export type StatusItem = {
  id: string;
  userId: string;
  type: StatusType;
  textContent: string | null;
  backgroundColor: string | null;
  imageUrl: string | null;
  videoUrl?: string | null;
  visibility: 'public';
  expiresAt: string;
  createdAt: string;
  reactionCount?: number;
  reactedByMe?: boolean;
  author: StatusAuthor;
};

export type PaginatedStatuses = {
  items: StatusItem[];
  pagination: PaginationMeta;
};
