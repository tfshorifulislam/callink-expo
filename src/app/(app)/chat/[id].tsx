import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { DecryptedAttachment } from '@/components/chat/DecryptedAttachment';
import { AvatarBadge } from '@/components/home/AvatarBadge';
import { ConversationDetailsModal } from '@/components/home/ConversationDetailsModal';
import { Brand } from '@/constants/brand';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/providers/auth-provider';
import { ApiError } from '@/services/api/client';
import {
  loadCachedConversations,
  loadCachedMessages,
  saveCachedMessages,
} from '@/services/cache/chat-cache';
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
  uploadAttachmentFile,
} from '@/services/api/messages.api';
import { readLocalFileAsArrayBuffer } from '@/services/api/upload-utils';
import {
  useActiveGroupCallForConversation,
  useCallStore,
} from '@/services/calls/callStore';
import {
  decryptMessageForDisplay,
  encryptMediaForChat,
  encryptTextForChat,
} from '@/services/e2ee/chatE2ee';
import { getE2eeManager, type E2eeManager } from '@/services/e2ee/e2eeManager';
import { encryptMediaBytes } from '@/services/e2ee/mediaCrypto';
import {
  connectMobileSocket,
  emitTyping,
  joinConversationRoom,
  leaveConversationRoom,
  SOCKET_EVENTS,
} from '@/services/socket';
import type { Chat, EncryptedMediaDescriptor, Message } from '@/types/chat';

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const AES_GCM_TAG_BYTES = 16;
const MAX_ATTACHMENT_PLAINTEXT_BYTES =
  MAX_ATTACHMENT_BYTES - AES_GCM_TAG_BYTES;

type PendingAttachment = {
  uri: string;
  fileName: string;
  mimeType: string;
  byteSize?: number;
  isImage: boolean;
};

export default function ChatRoomScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const conversationId = typeof id === 'string' ? id : '';
  const theme = useTheme();
  const insets = useSafeAreaInsets();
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
  const [isOffline, setIsOffline] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [androidKeyboardPadding, setAndroidKeyboardPadding] = useState(0);
  const [pendingAttachment, setPendingAttachment] =
    useState<PendingAttachment | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [e2eeError, setE2eeError] = useState<string | null>(null);
  const [e2eeReady, setE2eeReady] = useState(false);

  const listRef = useRef<FlatList<Message> | null>(null);
  const e2eeManagerRef = useRef<E2eeManager | null>(null);

  useEffect(() => {
    if (!currentUserId) {
      e2eeManagerRef.current = null;
      setE2eeReady(false);
      return;
    }

    let active = true;
    const manager = getE2eeManager(currentUserId);
    e2eeManagerRef.current = manager;

    void manager
      .ensureInitialized('Callink Mobile')
      .then(() => {
        if (active) {
          setE2eeError(null);
          setE2eeReady(true);
        }
        void manager.replenishPreKeysIfLow().catch((err) => {
          console.warn('[E2EE] Pre-key replenish failed', err);
        });
      })
      .catch((err) => {
        if (active) {
          setE2eeError(
            err instanceof Error
              ? err.message
              : 'End-to-end encryption is unavailable.'
          );
          setE2eeReady(false);
        }
      });

    return () => {
      active = false;
    };
  }, [currentUserId]);

  useEffect(() => {
    const manager = e2eeManagerRef.current;
    if (!manager || !e2eeReady) return;

    const pending = messages.filter(
      (message) =>
        message.isEncrypted &&
        !message.decrypted &&
        Boolean(message.encryptedEnvelopes?.length)
    );
    if (pending.length === 0) return;

    let active = true;
    void (async () => {
      const decryptedMessages: Message[] = [];
      for (const message of pending) {
        const decrypted = await decryptMessageForDisplay(manager, message);
        decryptedMessages.push({ ...decrypted, decrypted: true });
      }
      if (!active) return;

      const byId = new Map(
        decryptedMessages.map((message) => [message.id, message])
      );
      setMessages((prev) =>
        prev.map((message) => byId.get(message.id) ?? message)
      );
    })();

    return () => {
      active = false;
    };
  }, [messages, e2eeReady]);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', (e) => {
      if (Platform.OS === 'android') {
        const extra = Math.max(0, e.endCoordinates.height - insets.bottom);
        setAndroidKeyboardPadding(extra);
      }
      setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: true });
      }, 60);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      if (Platform.OS === 'android') {
        setAndroidKeyboardPadding(0);
      }
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [insets.bottom]);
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
      setIsOffline(false);
      if (currentUserId) {
        void saveCachedMessages(currentUserId, conversationId, msgRes.items);
      }
      if (conv.unreadCount > 0) {
        void markConversationRead(conversationId).catch(() => {});
      }
    } catch (err) {
      const isNetworkFailure =
        err instanceof ApiError &&
        (err.status === 0 || err.code === 'NETWORK_ERROR' || err.code === 'TIMEOUT');
      if (isNetworkFailure) {
        setIsOffline(true);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to load conversation');
      }
    } finally {
      setLoading(false);
    }
  }, [conversationId, currentUserId]);

  useEffect(() => {
    if (!loading && currentUserId && conversationId && messages.length > 0) {
      void saveCachedMessages(currentUserId, conversationId, messages);
    }
  }, [conversationId, currentUserId, loading, messages]);

  useEffect(() => {
    if (!conversationId) return;
    let active = true;
    void (async () => {
      if (currentUserId) {
        const [cachedConvs, cachedMsgs] = await Promise.all([
          loadCachedConversations(currentUserId),
          loadCachedMessages(currentUserId, conversationId),
        ]);
        if (active) {
          const matched = cachedConvs.find((c) => c.id === conversationId);
          if (matched) setChat(matched);
          if (cachedMsgs.length > 0) {
            setMessages(cachedMsgs);
            setLoading(false);
          }
        }
      }
      try {
        const [conv, msgRes] = await Promise.all([
          getConversation(conversationId),
          getMessages(conversationId, { page: 1, limit: 50 }),
        ]);
        if (!active) return;
        setChat(conv);
        setMessages(msgRes.items);
        setError(null);
        setIsOffline(false);
        if (currentUserId) {
          void saveCachedMessages(currentUserId, conversationId, msgRes.items);
        }
        if (conv.unreadCount > 0) {
          void markConversationRead(conversationId).catch(() => {});
        }
      } catch (err) {
        if (!active) return;
        const isNetworkFailure =
          err instanceof ApiError &&
          (err.status === 0 || err.code === 'NETWORK_ERROR' || err.code === 'TIMEOUT');
        if (isNetworkFailure) {
          setIsOffline(true);
        } else {
          setMessages((prev) => {
            if (prev.length === 0) {
              setError(
                err instanceof Error ? err.message : 'Failed to load conversation'
              );
            }
            return prev;
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [conversationId, currentUserId]);

  useEffect(() => {
    if (!loading && currentUserId && conversationId && messages.length > 0) {
      void saveCachedMessages(currentUserId, conversationId, messages);
    }
  }, [conversationId, currentUserId, loading, messages]);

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
      setMessages((prev) =>
        prev.map((existing) => {
          if (existing.id !== msg.id) return existing;
          if (existing.isEncrypted && msg.isEncrypted && existing.decrypted) {
            return {
              ...msg,
              content: existing.content,
              encryptedMedia: existing.encryptedMedia,
              sharedStatus: existing.sharedStatus,
              decryptionError: existing.decryptionError,
              decrypted: true,
            };
          }
          return msg;
        })
      );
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

  const handlePickPhoto = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission required', 'Allow photo library access to send images.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.75,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    if (asset.fileSize && asset.fileSize > MAX_ATTACHMENT_PLAINTEXT_BYTES) {
      Alert.alert('File too large', 'Maximum attachment size is 25 MB.');
      return;
    }
    setPendingAttachment({
      uri: asset.uri,
      fileName: asset.fileName || `photo-${Date.now()}.jpg`,
      mimeType: asset.mimeType || 'image/jpeg',
      byteSize: asset.fileSize,
      isImage: true,
    });
  };

  const handlePickDocument = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    if (asset.size && asset.size > MAX_ATTACHMENT_PLAINTEXT_BYTES) {
      Alert.alert('File too large', 'Maximum attachment size is 25 MB.');
      return;
    }
    const mime = asset.mimeType || 'application/octet-stream';
    setPendingAttachment({
      uri: asset.uri,
      fileName: asset.name || `file-${Date.now()}`,
      mimeType: mime,
      byteSize: asset.size,
      isImage: mime.startsWith('image/'),
    });
  };

  const handleOpenAttachMenu = () => {
    Alert.alert('Attach to message', undefined, [
      { text: 'Photo from Gallery', onPress: () => void handlePickPhoto() },
      { text: 'Document / File', onPress: () => void handlePickDocument() },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const handleSend = async () => {
    const trimmed = draft.trim();
    if ((!trimmed && !pendingAttachment) || !conversationId || sending) return;

    const manager = e2eeManagerRef.current;
    if (!manager || !chat) {
      Alert.alert(
        'Secure messaging unavailable',
        'End-to-end encryption is still initializing. Please try again in a moment.'
      );
      return;
    }

    setSending(true);
    setUploadProgress(0);
    emitTyping(conversationId, false);

    const attachmentToSend = pendingAttachment;
    const replyId = replyingTo?.id;

    try {
      if (attachmentToSend) {
        const buffer = await readLocalFileAsArrayBuffer(attachmentToSend.uri);
        if (!buffer || buffer.byteLength === 0) {
          throw new Error('Selected file is empty.');
        }
        if (buffer.byteLength > MAX_ATTACHMENT_PLAINTEXT_BYTES) {
          throw new Error('Maximum attachment size is 25 MB.');
        }

        const encrypted = await encryptMediaBytes(buffer);
        setUploadProgress(3);

        const uploaded = await uploadAttachmentFile(
          conversationId,
          {
            data: encrypted.ciphertext,
            fileName: attachmentToSend.fileName,
            mimeType: 'application/octet-stream',
          },
          (pct) =>
            setUploadProgress(
              Math.min(85, Math.max(3, Math.round(pct * 0.85)))
            )
        );

        const descriptor: EncryptedMediaDescriptor = {
          keyBase64: encrypted.keyBase64,
          ivBase64: encrypted.ivBase64,
          sha256Base64: encrypted.sha256Base64,
          fileName: attachmentToSend.fileName,
          mimeType: attachmentToSend.mimeType,
          byteSize: buffer.byteLength,
        };

        const isImage = attachmentToSend.mimeType.startsWith('image/');
        const encryptedSend = await encryptMediaForChat(
          manager,
          chat,
          currentUserId,
          descriptor,
          {
            caption: trimmed || undefined,
            replyToId: replyId,
            attachmentToken: uploaded.attachmentToken,
            messageType: isImage ? 'image' : 'file',
          }
        );

        if (encryptedSend.distribution) {
          await sendMessage(conversationId, encryptedSend.distribution);
        }

        const sent = await sendMessage(conversationId, encryptedSend.primary);
        const hydrated: Message = {
          ...sent,
          content: trimmed,
          isEncrypted: true,
          encryptedMedia: descriptor,
          localPreviewUrl: attachmentToSend.uri,
        };

        setUploadProgress(100);
        setPendingAttachment(null);
        setDraft('');
        setMessages((prev) =>
          prev.some((m) => m.id === hydrated.id) ? prev : [...prev, hydrated]
        );
      } else if (trimmed) {
        const encryptedSend = await encryptTextForChat(
          manager,
          chat,
          currentUserId,
          trimmed,
          replyId
        );

        if (encryptedSend.distribution) {
          await sendMessage(conversationId, encryptedSend.distribution);
        }

        const sent = await sendMessage(conversationId, encryptedSend.primary);
        const hydrated: Message = {
          ...sent,
          content: trimmed,
          isEncrypted: true,
        };

        setDraft('');
        setMessages((prev) =>
          prev.some((m) => m.id === hydrated.id) ? prev : [...prev, hydrated]
        );
      }

      setReplyingTo(null);
    } catch (err) {
      Alert.alert(
        'Send failed',
        err instanceof Error ? err.message : 'Could not send message.'
      );
    } finally {
      setSending(false);
      setUploadProgress(0);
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

  const startCall = useCallStore((state) => state.startCall);
  const startGroupCall = useCallStore((state) => state.startGroupCall);
  const joinGroupCallForConversation = useCallStore(
    (state) => state.joinGroupCallForConversation
  );
  const directCallState = useCallStore((state) => state.directState);
  const groupCallState = useCallStore((state) => state.groupState);
  const activeGroupCall = useActiveGroupCallForConversation(conversationId);
  const callInProgress = directCallState !== 'idle' || groupCallState !== 'idle';
  const callsBlocked =
    !chat ||
    chat.relationshipStatus === 'blocked' ||
    Boolean(chat.blockedBy) ||
    chat.requestStatus === 'pending';
  const callsDisabled =
    !chat || callInProgress || callsBlocked || Platform.OS === 'web';

  const handleStartCall = (callType: 'audio' | 'video') => {
    if (!chat || callsDisabled) return;

    if (chat.type === 'group') {
      if (activeGroupCall) {
        void joinGroupCallForConversation(chat.id);
      } else {
        void startGroupCall({
          conversationId: chat.id,
          callType,
          peer: null,
        });
      }
      return;
    }

    const participant = chat.participant;
    void startCall({
      conversationId: chat.id,
      callType,
      peer: participant
        ? {
            id: participant.id,
            name: participant.name,
            username: participant.username,
            avatarUrl: participant.avatarUrl,
          }
        : null,
    });
  };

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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`View ${chat.name} profile`}
            onPress={() => setDetailsOpen(true)}
            style={({ pressed }) => [styles.headerMeta, pressed && { opacity: 0.75 }]}>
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
            <SymbolView
              name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
              size={16}
              tintColor={theme.textSecondary}
            />
          </Pressable>
        ) : (
          <Text style={[styles.headerName, { color: theme.text }]}>Chat</Text>
        )}
        {chat ? (
          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Start audio call"
              disabled={callsDisabled}
              onPress={() => handleStartCall('audio')}
              hitSlop={6}
              style={({ pressed }) => [
                styles.headerActionButton,
                { backgroundColor: theme.backgroundElement },
                (pressed || callsDisabled) && { opacity: 0.4 },
              ]}>
              <SymbolView
                name={{ ios: 'phone.fill', android: 'call', web: 'call' }}
                size={18}
                tintColor={theme.text}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Start video call"
              disabled={callsDisabled}
              onPress={() => handleStartCall('video')}
              hitSlop={6}
              style={({ pressed }) => [
                styles.headerActionButton,
                { backgroundColor: theme.backgroundElement },
                (pressed || callsDisabled) && { opacity: 0.4 },
              ]}>
              <SymbolView
                name={{ ios: 'video.fill', android: 'videocam', web: 'videocam' }}
                size={18}
                tintColor={theme.text}
              />
            </Pressable>
          </View>
        ) : null}
      </View>

      {Platform.OS !== 'web' &&
      chat?.type === 'group' &&
      activeGroupCall &&
      groupCallState === 'idle' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Join the group call in progress"
          onPress={() => void joinGroupCallForConversation(chat.id)}
          style={({ pressed }) => [
            styles.groupCallBanner,
            {
              backgroundColor: theme.brandSoft,
              borderBottomColor: theme.border,
              opacity: pressed ? 0.8 : 1,
            },
          ]}>
          <SymbolView
            name={{ ios: 'video.fill', android: 'videocam', web: 'videocam' }}
            size={18}
            tintColor={Brand.colors.primaryForegroundDark}
          />
          <View style={styles.groupCallBannerTextWrap}>
            <Text
              numberOfLines={1}
              style={[styles.groupCallBannerTitle, { color: theme.text }]}>
              Group call in progress
            </Text>
            <Text
              numberOfLines={1}
              style={[styles.groupCallBannerSub, { color: theme.textSecondary }]}>
              {activeGroupCall.participantCount}{' '}
              {activeGroupCall.participantCount === 1
                ? 'participant'
                : 'participants'}{' '}
              · {activeGroupCall.callType === 'video' ? 'Video' : 'Audio'}
            </Text>
          </View>
          <Text style={styles.groupCallBannerJoin}>Join</Text>
        </Pressable>
      ) : null}

      {isOffline ? (
        <View
          style={[
            styles.offlineBanner,
            { backgroundColor: theme.backgroundElement, borderBottomColor: theme.border },
          ]}>
          <SymbolView
            name={{ ios: 'wifi.slash', android: 'wifi_off', web: 'wifi_off' }}
            size={14}
            tintColor={theme.textSecondary}
          />
          <Text style={[styles.offlineText, { color: theme.textSecondary }]}>
            Offline — showing cached messages
          </Text>
        </View>
      ) : null}

      {e2eeError ? (
        <View
          style={[
            styles.offlineBanner,
            { backgroundColor: theme.backgroundElement, borderBottomColor: theme.border },
          ]}>
          <SymbolView
            name={{ ios: 'lock.fill', android: 'lock', web: 'lock' }}
            size={14}
            tintColor={theme.error}
          />
          <Text
            numberOfLines={2}
            style={[styles.offlineText, { color: theme.error, flex: 1 }]}>
            Secure messaging unavailable: {e2eeError}
          </Text>
        </View>
      ) : null}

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
        style={[
          styles.flex,
          Platform.OS === 'android' && androidKeyboardPadding > 0
            ? { paddingBottom: androidKeyboardPadding }
            : null,
        ]}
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
              const hasMedia =
                !isDeleted && Boolean(item.encryptedMedia || item.attachment);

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
                  {hasMedia ? <DecryptedAttachment message={item} /> : null}

                  {isDeleted || Boolean(item.content) || !hasMedia ? (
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
                  ) : null}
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

        {pendingAttachment ? (
          <View
            style={[
              styles.attachPreviewBar,
              { backgroundColor: theme.backgroundElement, borderTopColor: theme.border },
            ]}>
            {pendingAttachment.isImage ? (
              <Image
                source={{ uri: pendingAttachment.uri }}
                style={styles.attachThumb}
                contentFit="cover"
              />
            ) : (
              <SymbolView
                name={{ ios: 'doc.fill', android: 'description', web: 'description' }}
                size={20}
                tintColor={Brand.colors.primaryRing}
              />
            )}
            <View style={{ flex: 1, gap: 3 }}>
              <Text numberOfLines={1} style={[styles.replyText, { color: theme.text }]}>
                {pendingAttachment.fileName}
              </Text>
              {sending && uploadProgress > 0 ? (
                <View style={[styles.uploadTrack, { backgroundColor: theme.border }]}>
                  <View
                    style={[
                      styles.uploadFill,
                      { width: `${uploadProgress}%`, backgroundColor: Brand.colors.primary },
                    ]}
                  />
                </View>
              ) : null}
            </View>
            {!sending ? (
              <Pressable onPress={() => setPendingAttachment(null)} hitSlop={8}>
                <SymbolView
                  name={{ ios: 'xmark', android: 'close', web: 'close' }}
                  size={16}
                  tintColor={theme.textSecondary}
                />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <View
          style={[
            styles.composer,
            { backgroundColor: theme.card, borderTopColor: theme.border },
          ]}>
          <Pressable
            accessibilityLabel="Attach image or file"
            disabled={sending}
            onPress={handleOpenAttachMenu}
            style={({ pressed }) => [
              styles.attachBtn,
              { backgroundColor: theme.backgroundElement },
              pressed && { opacity: 0.7 },
            ]}>
            <SymbolView
              name={{ ios: 'plus', android: 'attach_file', web: 'attach_file' }}
              size={20}
              tintColor={theme.text}
            />
          </Pressable>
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
            disabled={(!draft.trim() && !pendingAttachment) || sending}
            onPress={() => void handleSend()}
            style={({ pressed }) => [
              styles.sendBtn,
              {
                backgroundColor: Brand.colors.primary,
                opacity:
                  (!draft.trim() && !pendingAttachment) || sending
                    ? 0.5
                    : pressed
                      ? 0.85
                      : 1,
              },
            ]}>
            {sending ? (
              <ActivityIndicator color={Brand.colors.primaryForeground} size="small" />
            ) : (
              <SymbolView
                name={{ ios: 'arrow.up', android: 'send', web: 'send' }}
                size={18}
                tintColor={Brand.colors.primaryForeground}
              />
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <ConversationDetailsModal
        visible={detailsOpen}
        chat={chat}
        currentUserId={currentUserId}
        messages={messages}
        onClose={() => setDetailsOpen(false)}
        onChatUpdated={(updated) => setChat(updated)}
      />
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
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerActionButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupCallBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  groupCallBannerTextWrap: { flex: 1, minWidth: 0 },
  groupCallBannerTitle: { fontSize: 13, fontWeight: '700' },
  groupCallBannerSub: { fontSize: 12, marginTop: 1 },
  groupCallBannerJoin: {
    color: Brand.colors.primaryForegroundDark,
    fontSize: 13,
    fontWeight: '800',
  },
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
  offlineBanner: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  offlineText: { fontSize: 12, fontWeight: '600' },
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
  attachBtn: {
    alignItems: 'center',
    borderRadius: 20,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  attachPreviewBar: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  attachThumb: {
    borderRadius: 8,
    height: 40,
    width: 40,
  },
  uploadTrack: {
    borderRadius: 999,
    height: 4,
    overflow: 'hidden',
    width: '100%',
  },
  uploadFill: { height: '100%' },
  bubbleImage: {
    borderRadius: 12,
    height: 190,
    marginBottom: 4,
    width: 220,
  },
  fileChip: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    marginBottom: 4,
    minWidth: 160,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  fileName: { fontSize: 13, fontWeight: '600' },
  fileSize: { fontSize: 11 },
});
