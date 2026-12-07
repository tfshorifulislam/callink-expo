import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AvatarBadge } from '@/components/home/AvatarBadge';
import { Brand } from '@/constants/brand';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/providers/auth-provider';
import {
  acceptMessageRequest,
  getConversation,
  rejectMessageRequest,
} from '@/services/api/conversations.api';
import {
  deleteMessage,
  getMessages,
  markConversationRead,
  sendMessage,
  starMessage,
  toggleMessageReaction,
  unstarMessage,
} from '@/services/api/messages.api';
import {
  connectMobileSocket,
  emitTyping,
  joinConversationRoom,
  leaveConversationRoom,
  SOCKET_EVENTS,
} from '@/services/socket';
import type { Chat, Message } from '@/types/chat';

export default function ChatRoomScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const conversationId = typeof id === 'string' ? id : '';
  const theme = useTheme();
  const { session } = useAuth();
  const currentUserId = session?.user.id ?? '';

  const [chat, setChat] = useState<Chat | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [typingName, setTypingName] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);

  const listRef = useRef<FlatList<Message> | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadChatAndMessages = useCallback(async () => {
    if (!conversationId) return;
    setLoading(true);
    setError(null);
    try {
      const [conv, msgRes] = await Promise.all([
        getConversation(conversationId),
        getMessages(conversationId, { page: 1, limit: 50 }),
      ]);
      setChat(conv);
      setMessages(msgRes.items);
      if (conv.unreadCount > 0) {
        void markConversationRead(conversationId).catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load conversation');
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    if (!conversationId) return;
    let active = true;
    void Promise.all([
      getConversation(conversationId),
      getMessages(conversationId, { page: 1, limit: 50 }),
    ])
      .then(([conv, msgRes]) => {
        if (!active) return;
        setChat(conv);
        setMessages(msgRes.items);
        setError(null);
        if (conv.unreadCount > 0) {
          void markConversationRead(conversationId).catch(() => {});
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load conversation');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [conversationId]);

  useEffect(() => {
    if (!conversationId) return;
    let activeSocket: Awaited<ReturnType<typeof connectMobileSocket>> = null;

    const handleNew = (msg: Message) => {
      if (msg.conversationId !== conversationId) return;
      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg];
      });
      if (msg.senderId !== currentUserId) {
        void markConversationRead(conversationId).catch(() => {});
      }
    };

    const handleUpdated = (msg: Message) => {
      if (msg.conversationId !== conversationId) return;
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
    };

    const handleDeleted = (payload: { id: string; conversationId: string; deletedAt: string | null }) => {
      if (payload.conversationId !== conversationId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === payload.id
            ? { ...m, content: '', deletedAt: payload.deletedAt ?? new Date().toISOString() }
            : m
        )
      );
    };

    const handleTypingStart = (payload: { conversationId: string; userId: string; userName?: string }) => {
      if (payload.conversationId !== conversationId || payload.userId === currentUserId) return;
      setTypingName(payload.userName || 'Typing');
    };

    const handleTypingStop = (payload: { conversationId: string; userId: string }) => {
      if (payload.conversationId !== conversationId || payload.userId === currentUserId) return;
      setTypingName(null);
    };

    void connectMobileSocket().then((sock) => {
      if (!sock) return;
      activeSocket = sock;
      joinConversationRoom(conversationId);
      sock.on(SOCKET_EVENTS.MESSAGE_NEW, handleNew);
      sock.on(SOCKET_EVENTS.MESSAGE_UPDATED, handleUpdated);
      sock.on(SOCKET_EVENTS.MESSAGE_DELETED, handleDeleted);
      sock.on(SOCKET_EVENTS.TYPING_START, handleTypingStart);
      sock.on(SOCKET_EVENTS.TYPING_STOP, handleTypingStop);
    });

    return () => {
      leaveConversationRoom(conversationId);
      if (activeSocket) {
        activeSocket.off(SOCKET_EVENTS.MESSAGE_NEW, handleNew);
        activeSocket.off(SOCKET_EVENTS.MESSAGE_UPDATED, handleUpdated);
        activeSocket.off(SOCKET_EVENTS.MESSAGE_DELETED, handleDeleted);
        activeSocket.off(SOCKET_EVENTS.TYPING_START, handleTypingStart);
        activeSocket.off(SOCKET_EVENTS.TYPING_STOP, handleTypingStop);
      }
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    };
  }, [conversationId, currentUserId]);

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!conversationId) return;
    emitTyping(conversationId, val.trim().length > 0);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    if (val.trim().length > 0) {
      typingTimerRef.current = setTimeout(() => {
        emitTyping(conversationId, false);
      }, 2500);
    }
  };

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed || !conversationId || sending) return;
    setSending(true);
    setDraft('');
    emitTyping(conversationId, false);
    try {
      const sent = await sendMessage(conversationId, {
        content: trimmed,
        messageType: 'text',
        replyToId: replyingTo?.id,
      });
      setReplyingTo(null);
      setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
    } catch (err) {
      setDraft(trimmed);
      Alert.alert(
        'Message failed',
        err instanceof Error ? err.message : 'Could not send message.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleMessageLongPress = (msg: Message) => {
    if (msg.deletedAt) return;
    const isMine = msg.senderId === currentUserId;
    const buttons: Parameters<typeof Alert.alert>[2] = [
      { text: 'Reply', onPress: () => setReplyingTo(msg) },
      {
        text: 'React ❤️',
        onPress: () => {
          void toggleMessageReaction(msg.id, '❤️')
            .then((res) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === res.messageId ? { ...m, reactions: res.reactions } : m
                )
              );
            })
            .catch(() => {});
        },
      },
      {
        text: msg.isStarred ? 'Unstar' : 'Star',
        onPress: () => {
          const op = msg.isStarred ? unstarMessage(msg.id) : starMessage(msg.id);
          void op
            .then(() => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === msg.id ? { ...m, isStarred: !msg.isStarred } : m
                )
              );
            })
            .catch(() => {});
        },
      },
    ];
    if (isMine) {
      buttons.push({
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void deleteMessage(msg.id)
            .then((deleted) => {
              setMessages((prev) =>
                prev.map((m) => (m.id === deleted.id ? deleted : m))
              );
            })
            .catch(() => {});
        },
      });
    }
    buttons.push({ text: 'Cancel', style: 'cancel' });
    Alert.alert('Message actions', undefined, buttons);
  };

  const isPendingIncoming =
    chat?.type === 'private' &&
    chat.requestStatus === 'pending' &&
    chat.requestInitiatorId !== currentUserId;

  return (
    <SafeAreaView
      style={[styles.screen, { backgroundColor: theme.background }]}
      edges={['top', 'bottom']}>
      <View
        style={[
          styles.header,
          { backgroundColor: theme.card, borderBottomColor: theme.border },
        ]}>
        <Pressable onPress={() => router.back()} hitSlop={8} style={styles.backBtn}>
          <SymbolView
            name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
            size={22}
            tintColor={theme.text}
          />
        </Pressable>
        {chat ? (
          <View style={styles.headerMeta}>
            <AvatarBadge
              uri={chat.avatar ?? chat.participant?.avatarUrl ?? null}
              name={chat.name}
              size={38}
              online={chat.type === 'private' && chat.online}
              isGroup={chat.type === 'group'}
            />
            <View style={styles.headerTitles}>
              <Text numberOfLines={1} style={[styles.headerName, { color: theme.text }]}>
                {chat.name}
              </Text>
              <Text numberOfLines={1} style={[styles.headerSub, { color: theme.textSecondary }]}>
                {typingName
                  ? `${typingName}…`
                  : chat.type === 'group'
                    ? `${chat.memberCount} members`
                    : chat.online
                      ? 'Online'
                      : `@${chat.username}`}
              </Text>
            </View>
          </View>
        ) : (
          <Text style={[styles.headerName, { color: theme.text }]}>Chat</Text>
        )}
      </View>

      {isPendingIncoming && chat ? (
        <View
          style={[
            styles.requestBanner,
            { backgroundColor: theme.brandSoft, borderBottomColor: theme.border },
          ]}>
          <Text style={[styles.requestText, { color: Brand.colors.primaryForeground }]}>
            {chat.name} wants to send you a message.
          </Text>
          <View style={styles.requestActions}>
            <Pressable
              onPress={() =>
                void acceptMessageRequest(chat.id).then((updated) => setChat(updated))
              }
              style={[styles.reqBtn, { backgroundColor: Brand.colors.primary }]}>
              <Text style={styles.reqBtnText}>Accept</Text>
            </Pressable>
            <Pressable
              onPress={() =>
                void rejectMessageRequest(chat.id).then(() => router.back())
              }
              style={[styles.reqBtn, { backgroundColor: theme.card }]}>
              <Text style={[styles.reqBtnText, { color: theme.error }]}>Decline</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}>
        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator color={Brand.colors.primary} />
          </View>
        ) : error ? (
          <View style={styles.centered}>
            <Text style={[styles.errorText, { color: theme.error }]}>{error}</Text>
            <Pressable
              onPress={() => void loadChatAndMessages()}
              style={[styles.retryBtn, { borderColor: theme.border }]}>
              <Text style={{ color: theme.text, fontWeight: '600' }}>Retry</Text>
            </Pressable>
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.msgList}
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
            ListEmptyComponent={
              <View style={styles.centered}>
                <Text style={{ color: theme.textSecondary, fontSize: 13 }}>
                  No messages yet. Say hello!
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const isMine = item.senderId === currentUserId;
              const isDeleted = Boolean(item.deletedAt);
              return (
                <Pressable
                  onLongPress={() => handleMessageLongPress(item)}
                  style={[
                    styles.bubble,
                    {
                      alignSelf: isMine ? 'flex-end' : 'flex-start',
                      backgroundColor: isMine ? theme.bubbleOut : theme.bubbleIn,
                      borderColor: theme.border,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.msgContent,
                      {
                        color: theme.text,
                        fontStyle: isDeleted ? 'italic' : 'normal',
                        opacity: isDeleted ? 0.6 : 1,
                      },
                    ]}>
                    {isDeleted
                      ? 'This message was deleted'
                      : item.isEncrypted && !item.content
                        ? 'Encrypted message'
                        : item.content || `[${item.messageType}]`}
                  </Text>
                  <View style={styles.bubbleMeta}>
                    {item.reactions && item.reactions.length > 0 ? (
                      <Text style={styles.reactionTag}>
                        {item.reactions.map((r) => `${r.emoji} ${r.count}`).join(' ')}
                      </Text>
                    ) : null}
                    <Text style={[styles.msgTime, { color: theme.textSecondary }]}>
                      {new Date(item.createdAt).toLocaleTimeString('en-US', {
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </Text>
                  </View>
                </Pressable>
              );
            }}
          />
        )}

        {replyingTo ? (
          <View
            style={[
              styles.replyBar,
              { backgroundColor: theme.backgroundElement, borderTopColor: theme.border },
            ]}>
            <Text numberOfLines={1} style={[styles.replyText, { color: theme.textSecondary }]}>
              Replying to: {replyingTo.content || '[Media]'}
            </Text>
            <Pressable onPress={() => setReplyingTo(null)} hitSlop={8}>
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                size={16}
                tintColor={theme.textSecondary}
              />
            </Pressable>
          </View>
        ) : null}

        <View
          style={[
            styles.composer,
            { backgroundColor: theme.card, borderTopColor: theme.border },
          ]}>
          <TextInput
            value={draft}
            onChangeText={handleDraftChange}
            placeholder="Message..."
            placeholderTextColor={theme.textSecondary}
            multiline
            style={[
              styles.composerInput,
              {
                backgroundColor: theme.backgroundElement,
                borderColor: theme.border,
                color: theme.text,
              },
            ]}
          />
          <Pressable
            disabled={!draft.trim() || sending}
            onPress={() => void handleSend()}
            style={({ pressed }) => [
              styles.sendBtn,
              {
                backgroundColor: Brand.colors.primary,
                opacity: !draft.trim() || sending ? 0.5 : pressed ? 0.85 : 1,
              },
            ]}>
            <SymbolView
              name={{ ios: 'arrow.up', android: 'send', web: 'send' }}
              size={18}
              tintColor={Brand.colors.primaryForeground}
            />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  header: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  backBtn: { padding: 4 },
  headerMeta: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: 10 },
  headerTitles: { flex: 1, minWidth: 0 },
  headerName: { fontSize: 16, fontWeight: '700' },
  headerSub: { fontSize: 12 },
  requestBanner: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
    padding: 12,
  },
  requestText: { fontSize: 13, fontWeight: '600' },
  requestActions: { flexDirection: 'row', gap: 8 },
  reqBtn: { borderRadius: 10, paddingHorizontal: 14, paddingVertical: 7 },
  reqBtnText: {
    color: Brand.colors.primaryForeground,
    fontSize: 12,
    fontWeight: '700',
  },
  centered: {
    alignItems: 'center',
    flex: 1,
    gap: 10,
    justifyContent: 'center',
    padding: 24,
  },
  errorText: { fontSize: 14, textAlign: 'center' },
  retryBtn: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  msgList: { gap: 8, padding: 12 },
  bubble: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
    maxWidth: '80%',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  msgContent: { fontSize: 14, lineHeight: 20 },
  bubbleMeta: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'flex-end',
  },
  reactionTag: { fontSize: 11 },
  msgTime: { fontSize: 10 },
  replyBar: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  replyText: { flex: 1, fontSize: 12 },
  composer: {
    alignItems: 'flex-end',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  composerInput: {
    borderRadius: 20,
    borderWidth: 1,
    flex: 1,
    fontSize: 14,
    maxHeight: 100,
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  sendBtn: {
    alignItems: 'center',
    borderRadius: 20,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
});
