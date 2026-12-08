import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Brand } from '@/constants/brand';
import { useTheme } from '@/hooks/use-theme';
import {
  getConversationParticipants,
  muteConversation,
  pinConversation,
} from '@/services/api/conversations.api';
import { blockUser, getUserByUsername, unblockUser } from '@/services/api/users.api';
import type { Chat, ConversationParticipant, Message, PublicUser } from '@/types/chat';
import { AvatarBadge } from './AvatarBadge';

function formatLastSeen(iso?: string | null): string {
  if (!iso) return 'Last seen recently';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Last seen recently';
  return `Last seen ${date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })}`;
}

type ConversationDetailsModalProps = {
  visible: boolean;
  chat: Chat | null;
  currentUserId: string;
  messages: Message[];
  onClose: () => void;
  onChatUpdated: (next: Chat) => void;
};

export function ConversationDetailsModal({
  visible,
  chat,
  currentUserId,
  messages,
  onClose,
  onChatUpdated,
}: ConversationDetailsModalProps) {
  const theme = useTheme();
  const [userDetails, setUserDetails] = useState<PublicUser | null>(null);
  const [participants, setParticipants] = useState<ConversationParticipant[]>([]);
  const [loading, setLoading] = useState(false);

  const isGroup = chat?.type === 'group';
  const isBlocked = Boolean(
    chat && !isGroup && (chat.relationshipStatus === 'blocked' || chat.requestStatus === 'rejected')
  );
  const blockedByMe = Boolean(isBlocked && chat?.blockedBy === currentUserId);

  useEffect(() => {
    if (!visible || !chat) return;
    let active = true;

    const loadDetails = async () => {
      setLoading(true);
      try {
        if (chat.type === 'group') {
          const list = await getConversationParticipants(chat.id);
          if (active) setParticipants(list);
        } else if (chat.username) {
          const profile = await getUserByUsername(chat.username);
          if (active) setUserDetails(profile);
        }
      } catch {
        // Offline or non-fatal profile fetch error; fallback to chat metadata
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadDetails();
    return () => {
      active = false;
    };
  }, [chat, visible]);

  const sharedStats = useMemo(() => {
    let mediaCount = 0;
    let linkCount = 0;
    for (const m of messages) {
      if (m.deletedAt) continue;
      if (m.messageType === 'image' || m.attachment) mediaCount += 1;
      if (/https?:\/\/[^\s]+/i.test(m.content || '')) linkCount += 1;
    }
    return { mediaCount, linkCount };
  }, [messages]);

  if (!chat) return null;

  const displayName = userDetails?.name || chat.name;
  const displayUsername = userDetails?.username || chat.username;
  const displayAvatar =
    userDetails?.avatarUrl ?? chat.avatar ?? chat.participant?.avatarUrl ?? null;
  const isOnline = !isGroup && !isBlocked && (userDetails?.online ?? chat.online);
  const lastSeen = userDetails?.lastSeen ?? chat.participant?.lastSeen;
  const bioText = isGroup ? chat.description : userDetails?.bio || '';

  const statusText = isGroup
    ? `${participants.length || chat.memberCount} members`
    : isBlocked
      ? blockedByMe
        ? 'Blocked by you'
        : 'Blocked'
      : isOnline
        ? 'Online'
        : formatLastSeen(lastSeen);

  const handleTogglePin = async () => {
    const nextPinned = !chat.pinned;
    onChatUpdated({ ...chat, pinned: nextPinned });
    try {
      await pinConversation(chat.id, nextPinned);
    } catch {
      onChatUpdated(chat);
    }
  };

  const handleToggleMute = async () => {
    const nextMuted = !chat.muted;
    onChatUpdated({ ...chat, muted: nextMuted });
    try {
      await muteConversation(chat.id, nextMuted);
    } catch {
      onChatUpdated(chat);
    }
  };

  const handleBlockToggle = () => {
    const targetId = userDetails?.id || chat.participant?.id;
    if (!targetId) return;

    if (blockedByMe) {
      Alert.alert('Unblock User', `Unblock ${displayName}?`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unblock',
          onPress: () => {
            void unblockUser(targetId)
              .then(() => {
                onChatUpdated({
                  ...chat,
                  relationshipStatus: 'accepted',
                  blockedBy: null,
                });
                onClose();
              })
              .catch(() => {});
          },
        },
      ]);
      return;
    }

    Alert.alert('Block User', `Block ${displayName}? They will not be able to message you.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: () => {
          void blockUser(targetId)
            .then(() => {
              onChatUpdated({
                ...chat,
                relationshipStatus: 'blocked',
                blockedBy: currentUserId,
              });
              onClose();
            })
            .catch(() => {});
        },
      },
    ]);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            { backgroundColor: theme.card, borderColor: theme.border },
          ]}>
          <View style={styles.header}>
            <Text style={[styles.headerTitle, { color: theme.text }]}>
              {isGroup ? 'Group Info' : 'User Profile'}
            </Text>
            <Pressable onPress={onClose} hitSlop={8}>
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                size={20}
                tintColor={theme.textSecondary}
              />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            <View style={styles.hero}>
              <AvatarBadge
                uri={displayAvatar}
                name={displayName}
                size={84}
                online={isOnline}
                isGroup={isGroup}
              />
              <Text style={[styles.name, { color: theme.text }]}>{displayName}</Text>
              {displayUsername ? (
                <Text style={[styles.username, { color: theme.textSecondary }]}>
                  @{displayUsername}
                </Text>
              ) : null}
              <Text
                style={[
                  styles.statusText,
                  { color: isOnline ? '#22C55E' : theme.textSecondary },
                ]}>
                {statusText}
              </Text>
            </View>

            {loading ? (
              <ActivityIndicator color={Brand.colors.primary} style={{ marginVertical: 8 }} />
            ) : null}

            {bioText ? (
              <View
                style={[
                  styles.infoBox,
                  { backgroundColor: theme.backgroundElement, borderColor: theme.border },
                ]}>
                <Text style={[styles.infoLabel, { color: theme.textSecondary }]}>
                  {isGroup ? 'DESCRIPTION' : 'BIO'}
                </Text>
                <Text style={[styles.infoValue, { color: theme.text }]}>{bioText}</Text>
              </View>
            ) : null}

            <View
              style={[
                styles.infoBox,
                { backgroundColor: theme.backgroundElement, borderColor: theme.border },
              ]}>
              <View style={styles.detailRow}>
                <Text style={[styles.detailLabel, { color: theme.textSecondary }]}>
                  Shared media & files
                </Text>
                <Text style={[styles.detailValue, { color: theme.text }]}>
                  {sharedStats.mediaCount}
                </Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={[styles.detailLabel, { color: theme.textSecondary }]}>
                  Shared links
                </Text>
                <Text style={[styles.detailValue, { color: theme.text }]}>
                  {sharedStats.linkCount}
                </Text>
              </View>
            </View>

            {isGroup && participants.length > 0 ? (
              <View
                style={[
                  styles.infoBox,
                  { backgroundColor: theme.backgroundElement, borderColor: theme.border },
                ]}>
                <Text style={[styles.infoLabel, { color: theme.textSecondary }]}>
                  MEMBERS ({participants.length})
                </Text>
                {participants.map((p) => (
                  <View key={p.id} style={styles.memberRow}>
                    <AvatarBadge uri={p.avatarUrl} name={p.name} size={32} online={p.online} />
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={[styles.memberName, { color: theme.text }]}>
                        {p.name}
                      </Text>
                      <Text numberOfLines={1} style={[styles.memberUser, { color: theme.textSecondary }]}>
                        @{p.username}
                      </Text>
                    </View>
                    {p.role === 'admin' ? (
                      <View style={[styles.adminPill, { backgroundColor: theme.brandSoft }]}>
                        <Text style={styles.adminText}>Admin</Text>
                      </View>
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}

            <View style={styles.actionList}>
              <Pressable
                onPress={() => void handleTogglePin()}
                style={[
                  styles.actionRow,
                  { backgroundColor: theme.backgroundElement, borderColor: theme.border },
                ]}>
                <Text style={[styles.actionText, { color: theme.text }]}>
                  {chat.pinned ? 'Unpin conversation' : 'Pin conversation'}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void handleToggleMute()}
                style={[
                  styles.actionRow,
                  { backgroundColor: theme.backgroundElement, borderColor: theme.border },
                ]}>
                <Text style={[styles.actionText, { color: theme.text }]}>
                  {chat.muted ? 'Unmute notifications' : 'Mute notifications'}
                </Text>
              </Pressable>

              {!isGroup ? (
                <Pressable
                  onPress={handleBlockToggle}
                  style={[
                    styles.actionRow,
                    { backgroundColor: theme.backgroundElement, borderColor: theme.border },
                  ]}>
                  <Text style={[styles.actionText, { color: theme.error }]}>
                    {blockedByMe ? `Unblock ${displayName}` : `Block ${displayName}`}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: 'rgba(0,0,0,0.55)',
    flex: 1,
    justifyContent: 'flex-end',
  },
  card: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    maxHeight: '88%',
    padding: 16,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  body: { gap: 12, paddingBottom: 24 },
  hero: { alignItems: 'center', gap: 4, paddingVertical: 8 },
  name: { fontSize: 20, fontWeight: '700', marginTop: 6 },
  username: { fontSize: 13, fontWeight: '500' },
  statusText: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  infoBox: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
    padding: 12,
  },
  infoLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  infoValue: { fontSize: 14, lineHeight: 20 },
  detailRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  detailLabel: { fontSize: 13 },
  detailValue: { fontSize: 13, fontWeight: '700' },
  memberRow: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  memberName: { fontSize: 13, fontWeight: '600' },
  memberUser: { fontSize: 11 },
  adminPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  adminText: {
    color: Brand.colors.primaryForeground,
    fontSize: 10,
    fontWeight: '700',
  },
  actionList: { gap: 8 },
  actionRow: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  actionText: { fontSize: 14, fontWeight: '600' },
});
