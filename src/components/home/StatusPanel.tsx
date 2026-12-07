import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Brand } from '@/constants/brand';
import { useTheme } from '@/hooks/use-theme';
import {
  createTextStatus,
  deleteStatus,
  getPublicStatuses,
  resolveStatusMediaUrl,
  toggleStatusReaction,
} from '@/services/api/statuses.api';
import { getSocket, SOCKET_EVENTS } from '@/services/socket';
import type { StatusItem } from '@/types/chat';
import { AvatarBadge } from './AvatarBadge';

const STATUS_BG_COLORS = [
  '#273A48',
  '#17232C',
  '#3A4A22',
  '#4C1D95',
  '#9D174D',
  '#0F766E',
];

type StatusPanelProps = {
  currentUserId: string;
  onOpenChatWithUser: (userId: string) => void;
};

export function StatusPanel({ currentUserId, onOpenChatWithUser }: StatusPanelProps) {
  const theme = useTheme();
  const [onlyMine, setOnlyMine] = useState(false);
  const [items, setItems] = useState<StatusItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [textContent, setTextContent] = useState('');
  const [bgColor, setBgColor] = useState(STATUS_BG_COLORS[0]);
  const [posting, setPosting] = useState(false);

  const loadStatuses = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await getPublicStatuses({
          page: 1,
          limit: 30,
          userId: onlyMine ? currentUserId : undefined,
          excludeMine: !onlyMine,
        });
        const filtered = res.items.filter((item) =>
          onlyMine ? item.userId === currentUserId : item.userId !== currentUserId
        );
        setItems(filtered);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load statuses');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [currentUserId, onlyMine]
  );

  useEffect(() => {
    let active = true;
    void getPublicStatuses({
      page: 1,
      limit: 30,
      userId: onlyMine ? currentUserId : undefined,
      excludeMine: !onlyMine,
    })
      .then((res) => {
        if (!active) return;
        const filtered = res.items.filter((item) =>
          onlyMine ? item.userId === currentUserId : item.userId !== currentUserId
        );
        setItems(filtered);
        setError(null);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load statuses');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentUserId, onlyMine]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const handleReaction = (payload: {
      statusId: string;
      userId: string;
      reactionCount: number;
      reacted: boolean;
    }) => {
      setItems((prev) =>
        prev.map((item) =>
          item.id === payload.statusId
            ? {
                ...item,
                reactionCount: payload.reactionCount,
                reactedByMe:
                  payload.userId === currentUserId ? payload.reacted : item.reactedByMe,
              }
            : item
        )
      );
    };
    socket.on(SOCKET_EVENTS.STATUS_REACTION_UPDATED, handleReaction);
    return () => {
      socket.off(SOCKET_EVENTS.STATUS_REACTION_UPDATED, handleReaction);
    };
  }, [currentUserId]);

  const handleCreateStatus = async () => {
    const trimmed = textContent.trim();
    if (!trimmed || posting) return;
    setPosting(true);
    try {
      const created = await createTextStatus({
        textContent: trimmed,
        backgroundColor: bgColor,
      });
      setTextContent('');
      setComposerOpen(false);
      if (onlyMine) {
        setItems((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
      } else {
        setOnlyMine(true);
      }
    } catch (err) {
      Alert.alert(
        'Could not post Status',
        err instanceof Error ? err.message : 'Please try again.'
      );
    } finally {
      setPosting(false);
    }
  };

  const handleToggleLike = async (item: StatusItem) => {
    const wasReacted = Boolean(item.reactedByMe);
    const prevCount = item.reactionCount ?? 0;
    const nextReacted = !wasReacted;
    const nextCount = Math.max(0, prevCount + (nextReacted ? 1 : -1));

    setItems((prev) =>
      prev.map((s) =>
        s.id === item.id
          ? { ...s, reactedByMe: nextReacted, reactionCount: nextCount }
          : s
      )
    );
    try {
      const res = await toggleStatusReaction(item.id);
      setItems((prev) =>
        prev.map((s) =>
          s.id === item.id
            ? { ...s, reactedByMe: res.reactedByMe, reactionCount: res.reactionCount }
            : s
        )
      );
    } catch {
      setItems((prev) =>
        prev.map((s) =>
          s.id === item.id
            ? { ...s, reactedByMe: wasReacted, reactionCount: prevCount }
            : s
        )
      );
    }
  };

  const handleDelete = (item: StatusItem) => {
    Alert.alert('Delete Status', 'Remove this Status permanently?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void deleteStatus(item.id)
            .then(() => {
              setItems((prev) => prev.filter((s) => s.id !== item.id));
            })
            .catch(() => {});
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <View style={styles.headerTop}>
          <Text style={[styles.title, { color: theme.text }]}>Status</Text>
          <Pressable
            onPress={() => setComposerOpen(true)}
            style={({ pressed }) => [
              styles.newBtn,
              { backgroundColor: Brand.colors.primary },
              pressed && { opacity: 0.85 },
            ]}>
            <SymbolView
              name={{ ios: 'plus', android: 'add', web: 'add' }}
              size={16}
              tintColor={Brand.colors.primaryForeground}
            />
            <Text style={styles.newBtnText}>New</Text>
          </Pressable>
        </View>

        <View style={styles.tabs}>
          {(['Discover', 'My Status'] as const).map((label) => {
            const active = (label === 'My Status') === onlyMine;
            return (
              <Pressable
                key={label}
                onPress={() => setOnlyMine(label === 'My Status')}
                style={[
                  styles.tabPill,
                  {
                    backgroundColor: active ? Brand.colors.primary : theme.backgroundElement,
                  },
                ]}>
                <Text
                  style={[
                    styles.tabText,
                    { color: active ? Brand.colors.primaryForeground : theme.textSecondary },
                  ]}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {loading && items.length === 0 ? (
        <View style={styles.centered}>
          <ActivityIndicator color={Brand.colors.primary} />
        </View>
      ) : error && items.length === 0 ? (
        <View style={styles.centered}>
          <Text style={[styles.emptyTitle, { color: theme.error }]}>{error}</Text>
          <Pressable
            onPress={() => void loadStatuses()}
            style={[styles.retryBtn, { borderColor: theme.border }]}>
            <Text style={[styles.retryText, { color: theme.text }]}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadStatuses(true)}
              tintColor={Brand.colors.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.centered}>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                {onlyMine ? 'No active statuses' : 'No statuses yet'}
              </Text>
              <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
                {onlyMine
                  ? 'Share a status update that lasts 24 hours.'
                  : 'Status updates from other people will appear here.'}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const mediaUrl = resolveStatusMediaUrl(item.imageUrl);
            const isMine = item.userId === currentUserId;
            return (
              <View
                style={[
                  styles.card,
                  { backgroundColor: theme.card, borderColor: theme.border },
                ]}>
                <View style={styles.cardHeader}>
                  <View style={styles.authorRow}>
                    <AvatarBadge
                      uri={item.author.avatarUrl}
                      name={item.author.name}
                      size={36}
                    />
                    <View style={styles.authorMeta}>
                      <Text numberOfLines={1} style={[styles.authorName, { color: theme.text }]}>
                        {item.author.name}
                      </Text>
                      <Text numberOfLines={1} style={[styles.authorUser, { color: theme.textSecondary }]}>
                        @{item.author.username} ·{' '}
                        {new Date(item.createdAt).toLocaleTimeString('en-US', {
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </Text>
                    </View>
                  </View>

                  {isMine ? (
                    <Pressable onPress={() => handleDelete(item)} hitSlop={8}>
                      <SymbolView
                        name={{ ios: 'trash', android: 'delete', web: 'delete' }}
                        size={18}
                        tintColor={theme.textSecondary}
                      />
                    </Pressable>
                  ) : (
                    <Pressable
                      onPress={() => onOpenChatWithUser(item.author.id)}
                      hitSlop={8}>
                      <SymbolView
                        name={{ ios: 'bubble.left', android: 'chat', web: 'chat' }}
                        size={18}
                        tintColor={theme.textSecondary}
                      />
                    </Pressable>
                  )}
                </View>

                {item.type === 'text' ? (
                  <View
                    style={[
                      styles.textCanvas,
                      { backgroundColor: item.backgroundColor || '#273A48' },
                    ]}>
                    <Text style={styles.statusTextBody}>{item.textContent}</Text>
                  </View>
                ) : mediaUrl ? (
                  <Image
                    source={{ uri: mediaUrl }}
                    style={styles.mediaPreview}
                    contentFit="cover"
                  />
                ) : (
                  <View
                    style={[
                      styles.videoTag,
                      { backgroundColor: theme.backgroundElement },
                    ]}>
                    <SymbolView
                      name={{ ios: 'video.fill', android: 'videocam', web: 'videocam' }}
                      size={20}
                      tintColor={Brand.colors.primary}
                    />
                    <Text style={[styles.videoTagText, { color: theme.text }]}>
                      {item.textContent || 'Video Status'}
                    </Text>
                  </View>
                )}

                {item.type !== 'text' && item.textContent ? (
                  <Text style={[styles.caption, { color: theme.text }]}>
                    {item.textContent}
                  </Text>
                ) : null}

                <View style={styles.cardFooter}>
                  <Pressable
                    onPress={() => void handleToggleLike(item)}
                    style={({ pressed }) => [styles.likeBtn, pressed && { opacity: 0.7 }]}>
                    <SymbolView
                      name={{
                        ios: item.reactedByMe ? 'heart.fill' : 'heart',
                        android: item.reactedByMe ? 'favorite' : 'favorite_border',
                        web: item.reactedByMe ? 'favorite' : 'favorite_border',
                      }}
                      size={18}
                      tintColor={item.reactedByMe ? '#E11D48' : theme.textSecondary}
                    />
                    <Text style={[styles.likeCount, { color: theme.textSecondary }]}>
                      {item.reactionCount ?? 0}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          }}
        />
      )}

      <Modal
        visible={composerOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setComposerOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.card, borderColor: theme.border },
            ]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>New Status</Text>
              <Pressable onPress={() => setComposerOpen(false)} hitSlop={8}>
                <SymbolView
                  name={{ ios: 'xmark', android: 'close', web: 'close' }}
                  size={20}
                  tintColor={theme.textSecondary}
                />
              </Pressable>
            </View>

            <View style={[styles.composerPreview, { backgroundColor: bgColor }]}>
              <TextInput
                multiline
                maxLength={500}
                placeholder="Share what's on your mind..."
                placeholderTextColor="rgba(255,255,255,0.6)"
                value={textContent}
                onChangeText={setTextContent}
                style={styles.composerInput}
              />
            </View>

            <View style={styles.swatchRow}>
              {STATUS_BG_COLORS.map((hex) => (
                <Pressable
                  key={hex}
                  onPress={() => setBgColor(hex)}
                  style={[
                    styles.swatch,
                    { backgroundColor: hex },
                    bgColor === hex && {
                      borderColor: Brand.colors.primary,
                      borderWidth: 2,
                    },
                  ]}
                />
              ))}
            </View>

            <Pressable
              disabled={!textContent.trim() || posting}
              onPress={() => void handleCreateStatus()}
              style={({ pressed }) => [
                styles.publishBtn,
                {
                  backgroundColor: Brand.colors.primary,
                  opacity: !textContent.trim() || posting ? 0.5 : pressed ? 0.85 : 1,
                },
              ]}>
              <Text style={styles.publishText}>
                {posting ? 'Posting…' : 'Publish Status'}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  headerTop: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  title: { fontSize: 20, fontWeight: '700' },
  newBtn: {
    alignItems: 'center',
    borderRadius: 999,
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  newBtnText: {
    color: Brand.colors.primaryForeground,
    fontSize: 13,
    fontWeight: '700',
  },
  tabs: { flexDirection: 'row', gap: 8 },
  tabPill: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  tabText: { fontSize: 12, fontWeight: '700' },
  centered: {
    alignItems: 'center',
    flex: 1,
    gap: 8,
    justifyContent: 'center',
    padding: 24,
  },
  listContent: { gap: 12, padding: 14 },
  emptyTitle: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  emptySub: { fontSize: 13, textAlign: 'center' },
  retryBtn: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  retryText: { fontSize: 13, fontWeight: '600' },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    gap: 10,
    padding: 12,
  },
  cardHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  authorRow: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: 10 },
  authorMeta: { flex: 1, minWidth: 0 },
  authorName: { fontSize: 14, fontWeight: '700' },
  authorUser: { fontSize: 11 },
  textCanvas: {
    alignItems: 'center',
    borderRadius: 12,
    justifyContent: 'center',
    minHeight: 120,
    padding: 16,
  },
  statusTextBody: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  mediaPreview: {
    borderRadius: 12,
    height: 190,
    width: '100%',
  },
  videoTag: {
    alignItems: 'center',
    borderRadius: 12,
    flexDirection: 'row',
    gap: 8,
    padding: 14,
  },
  videoTagText: { fontSize: 13, fontWeight: '600' },
  caption: { fontSize: 13 },
  cardFooter: { flexDirection: 'row', alignItems: 'center' },
  likeBtn: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 4,
  },
  likeCount: { fontSize: 12, fontWeight: '600' },
  modalBackdrop: {
    backgroundColor: 'rgba(0,0,0,0.55)',
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    borderRadius: 20,
    borderWidth: 1,
    gap: 14,
    padding: 16,
  },
  modalHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  modalTitle: { fontSize: 17, fontWeight: '700' },
  composerPreview: {
    borderRadius: 14,
    minHeight: 140,
    padding: 14,
  },
  composerInput: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
    minHeight: 110,
    textAlignVertical: 'top',
  },
  swatchRow: { flexDirection: 'row', gap: 10 },
  swatch: { borderRadius: 999, height: 28, width: 28 },
  publishBtn: {
    alignItems: 'center',
    borderRadius: 12,
    paddingVertical: 12,
  },
  publishText: {
    color: Brand.colors.primaryForeground,
    fontSize: 14,
    fontWeight: '700',
  },
});
