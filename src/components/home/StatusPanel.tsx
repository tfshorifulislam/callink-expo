import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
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
  createImageStatus,
  createTextStatus,
  createVideoStatus,
  deleteStatus,
  getPublicStatuses,
  getVideoStatusQuota,
  MAX_MOBILE_VIDEO_BYTES,
  MAX_MOBILE_VIDEO_DURATION_SECONDS,
  resolveStatusMediaUrl,
  toggleStatusReaction,
  type VideoStatusQuota,
} from '@/services/api/statuses.api';
import { getSocket, SOCKET_EVENTS } from '@/services/socket';
import type { Chat, StatusItem } from '@/types/chat';
import { AvatarBadge } from './AvatarBadge';
import { ShareStatusModal } from './ShareStatusModal';

const MAX_TEXT_STATUS_LENGTH = 500;
const MAX_IMAGE_CAPTION_LENGTH = 700;
const PAGE_SIZE = 10;

const STATUS_BG_COLORS = [
  { hex: '#273A48', label: 'Callink Slate' },
  { hex: '#17232C', label: 'Midnight' },
  { hex: '#BFD535', label: 'Callink Lime' },
  { hex: '#0F766E', label: 'Deep Teal' },
  { hex: '#4F46E5', label: 'Indigo' },
  { hex: '#BE185D', label: 'Berry Rose' },
  { hex: '#B45309', label: 'Warm Amber' },
  { hex: '#334155', label: 'Graphite' },
] as const;

function getContrastTextColor(hex: string): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.slice(0, 6);
  if (full.length !== 6) return '#FFFFFF';
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return '#FFFFFF';
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#17232C' : '#FFFFFF';
}

function formatRelativeTime(isoString: string): string {
  const diffMs = Date.now() - new Date(isoString).getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60_000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function FilledHeartIcon({ size = 20, color = '#F43F5E' }: { size?: number; color?: string }) {
  const lobe = size * 0.52;
  const square = size * 0.52;
  return (
    <View
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      <View
        style={{
          width: square,
          height: square,
          backgroundColor: color,
          transform: [{ rotate: '-45deg' }],
          marginTop: size * 0.14,
          borderRadius: size * 0.06,
        }}
      />
      <View
        style={{
          position: 'absolute',
          width: lobe,
          height: lobe,
          borderRadius: lobe / 2,
          backgroundColor: color,
          top: size * 0.14,
          left: size * 0.12,
        }}
      />
      <View
        style={{
          position: 'absolute',
          width: lobe,
          height: lobe,
          borderRadius: lobe / 2,
          backgroundColor: color,
          top: size * 0.14,
          right: size * 0.12,
        }}
      />
    </View>
  );
}

type StatusPanelProps = {
  currentUserId: string;
  chats: Chat[];
  onBack?: () => void;
  onOpenChatWithUser: (userId: string) => void;
};

export function StatusPanel({
  currentUserId,
  chats,
  onBack,
  onOpenChatWithUser,
}: StatusPanelProps) {
  const theme = useTheme();
  const [onlyMine, setOnlyMine] = useState(false);
  const [items, setItems] = useState<StatusItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewportHeight, setViewportHeight] = useState(520);

  // Composer state
  const [composerOpen, setComposerOpen] = useState(false);
  const [textContent, setTextContent] = useState('');
  const [bgColor, setBgColor] = useState<string>(STATUS_BG_COLORS[0].hex);
  const [pickedImage, setPickedImage] = useState<{
    uri: string;
    fileName: string;
    mimeType: string;
  } | null>(null);
  const [pickedVideo, setPickedVideo] = useState<{
    uri: string;
    fileName: string;
    mimeType: string;
    byteSize: number;
    durationSeconds: number;
    width: number;
    height: number;
  } | null>(null);
  const [videoQuota, setVideoQuota] = useState<VideoStatusQuota | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [posting, setPosting] = useState(false);

  useEffect(() => {
    if (!composerOpen) return;
    void getVideoStatusQuota()
      .then((q) => setVideoQuota(q))
      .catch(() => {});
  }, [composerOpen]);

  // Modals / menus
  const [shareTarget, setShareTarget] = useState<StatusItem | null>(null);
  const [menuTarget, setMenuTarget] = useState<StatusItem | null>(null);

  const feedSeqRef = useRef(0);
  const reactingIdsRef = useRef<Set<string>>(new Set());

  const filterForTab = useCallback(
    (list: StatusItem[], mine: boolean) => {
      const seen = new Set<string>();
      return list.filter((s) => {
        if (seen.has(s.id)) return false;
        seen.add(s.id);
        return mine ? s.userId === currentUserId : s.userId !== currentUserId;
      });
    },
    [currentUserId]
  );

  const fetchStatuses = useCallback(
    async (mine: boolean, isRefresh = false) => {
      const seq = ++feedSeqRef.current;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await getPublicStatuses({
          page: 1,
          limit: PAGE_SIZE,
          userId: mine ? currentUserId : undefined,
          excludeMine: !mine,
        });
        if (seq !== feedSeqRef.current) return;
        setItems(filterForTab(res.items, mine));
        setPage(res.pagination.page);
        setTotalPages(res.pagination.totalPages);
      } catch (err) {
        if (seq !== feedSeqRef.current) return;
        setError(err instanceof Error ? err.message : 'Failed to load statuses');
      } finally {
        if (seq === feedSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [currentUserId, filterForTab]
  );

  useEffect(() => {
    let active = true;
    const seq = ++feedSeqRef.current;
    void getPublicStatuses({
      page: 1,
      limit: PAGE_SIZE,
      userId: onlyMine ? currentUserId : undefined,
      excludeMine: !onlyMine,
    })
      .then((res) => {
        if (!active || seq !== feedSeqRef.current) return;
        setItems(filterForTab(res.items, onlyMine));
        setPage(res.pagination.page);
        setTotalPages(res.pagination.totalPages);
        setError(null);
      })
      .catch((err) => {
        if (!active || seq !== feedSeqRef.current) return;
        setError(err instanceof Error ? err.message : 'Failed to load statuses');
      })
      .finally(() => {
        if (active && seq === feedSeqRef.current) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [currentUserId, filterForTab, onlyMine]);

  const handleLoadMore = useCallback(async () => {
    if (loadingMore || page >= totalPages) return;
    const seq = feedSeqRef.current;
    setLoadingMore(true);
    try {
      const nextPage = page + 1;
      const res = await getPublicStatuses({
        page: nextPage,
        limit: PAGE_SIZE,
        userId: onlyMine ? currentUserId : undefined,
        excludeMine: !onlyMine,
      });
      if (seq !== feedSeqRef.current) return;
      const nextFiltered = filterForTab(res.items, onlyMine);
      setItems((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        return [...prev, ...nextFiltered.filter((s) => !seen.has(s.id))];
      });
      setPage(res.pagination.page);
      setTotalPages(res.pagination.totalPages);
    } catch {
      // Non-fatal pagination error
    } finally {
      if (seq === feedSeqRef.current) {
        setLoadingMore(false);
      }
    }
  }, [currentUserId, filterForTab, loadingMore, onlyMine, page, totalPages]);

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

  const handleSwitchTab = (mine: boolean) => {
    if (mine === onlyMine) return;
    setItems([]);
    setLoading(true);
    setOnlyMine(mine);
  };

  const handlePickImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Permission required',
        'Please allow photo library access to post an Image Status.'
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.75,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    setPickedVideo(null);
    setPickedImage({
      uri: asset.uri,
      fileName: asset.fileName || `status-${Date.now()}.jpg`,
      mimeType: asset.mimeType || 'image/jpeg',
    });
  };

  const handlePickVideo = async () => {
    if (videoQuota && videoQuota.remaining <= 0) {
      Alert.alert(
        'Daily limit reached',
        'Maximum 3 video statuses per 24 hours.'
      );
      return;
    }

    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Permission required',
        'Please allow photo library access to post a Video Status.'
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['videos'],
      allowsEditing: false,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];

    const durationSeconds =
      typeof asset.duration === 'number' && asset.duration > 0
        ? Number((asset.duration / 1000).toFixed(2))
        : 0;
    if (durationSeconds <= 0) {
      Alert.alert('Invalid video', 'Could not read video duration. Please pick another file.');
      return;
    }
    if (durationSeconds > MAX_MOBILE_VIDEO_DURATION_SECONDS) {
      Alert.alert(
        'Video too long',
        'Video duration cannot exceed 30 seconds.'
      );
      return;
    }

    let byteSize = asset.fileSize ?? 0;
    if (!byteSize && Platform.OS !== 'web') {
      try {
        byteSize = new File(asset.uri).size ?? 0;
      } catch {
        byteSize = 0;
      }
    }
    if (byteSize > MAX_MOBILE_VIDEO_BYTES) {
      Alert.alert(
        'Video too large',
        'Video file size cannot exceed 30 MB.'
      );
      return;
    }

    setPickedImage(null);
    setPickedVideo({
      uri: asset.uri,
      fileName: asset.fileName || `status-${Date.now()}.mp4`,
      mimeType: asset.mimeType || 'video/mp4',
      byteSize: Math.max(1, byteSize),
      durationSeconds,
      width: asset.width || 1080,
      height: asset.height || 1920,
    });
  };

  const handlePublish = async () => {
    const trimmed = textContent.trim();
    if (posting) return;
    if (!pickedImage && !pickedVideo && !trimmed) return;

    setPosting(true);
    setUploadProgress(0);
    try {
      let created: StatusItem;
      if (pickedVideo) {
        const videoRes = await createVideoStatus(
          {
            uri: pickedVideo.uri,
            fileName: pickedVideo.fileName,
            mimeType: pickedVideo.mimeType,
            byteSize: pickedVideo.byteSize,
            durationSeconds: pickedVideo.durationSeconds,
            width: pickedVideo.width,
            height: pickedVideo.height,
            caption: trimmed || undefined,
          },
          (pct) => setUploadProgress(pct)
        );
        created = videoRes.status;
        setVideoQuota(videoRes.quota);
      } else if (pickedImage) {
        created = await createImageStatus(
          {
            uri: pickedImage.uri,
            fileName: pickedImage.fileName,
            mimeType: pickedImage.mimeType,
            caption: trimmed || undefined,
          },
          (pct) => setUploadProgress(pct)
        );
      } else {
        created = await createTextStatus({
          textContent: trimmed,
          backgroundColor: bgColor,
        });
      }

      setTextContent('');
      setPickedImage(null);
      setPickedVideo(null);
      setUploadProgress(0);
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
    if (reactingIdsRef.current.has(item.id)) return;
    reactingIdsRef.current.add(item.id);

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
      const res = await toggleStatusReaction(item.id, nextReacted);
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
    } finally {
      reactingIdsRef.current.delete(item.id);
    }
  };

  const confirmDelete = (item: StatusItem) => {
    Alert.alert('Delete Status?', 'This will permanently remove your Status post.', [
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

  const isMediaMode = Boolean(pickedImage || pickedVideo);
  const maxChars = isMediaMode ? MAX_IMAGE_CAPTION_LENGTH : MAX_TEXT_STATUS_LENGTH;

  return (
    <View style={styles.container}>
      {/* Slightly rounded header matching message-webapp */}
      <View style={styles.headerOuter}>
        <View
          style={[
            styles.headerPill,
            { backgroundColor: theme.card, borderColor: theme.border },
          ]}>
          <View style={styles.headerLeft}>
            {onBack ? (
              <Pressable
                accessibilityLabel="Back to chats"
                onPress={onBack}
                hitSlop={8}
                style={styles.backBtn}>
                <SymbolView
                  name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
                  size={20}
                  tintColor={theme.text}
                />
              </Pressable>
            ) : null}
            <View style={styles.tabGroup}>
            <Pressable
              onPress={() => handleSwitchTab(false)}
              style={styles.tabBtn}>
              <Text
                style={[
                  styles.tabLabel,
                  { color: !onlyMine ? theme.text : theme.textSecondary },
                ]}>
                Discover
              </Text>
              <View
                style={[
                  styles.tabUnderline,
                  { opacity: !onlyMine ? 1 : 0 },
                ]}
              />
            </Pressable>

            <Pressable
              onPress={() => handleSwitchTab(true)}
              style={styles.tabBtn}>
              <Text
                style={[
                  styles.tabLabel,
                  { color: onlyMine ? theme.text : theme.textSecondary },
                ]}>
                My Status
              </Text>
              <View
                style={[
                  styles.tabUnderline,
                  { opacity: onlyMine ? 1 : 0 },
                ]}
              />
            </Pressable>
          </View>
          </View>

          <View style={styles.headerActions}>
            <Pressable
              onPress={() => setComposerOpen(true)}
              style={({ pressed }) => [
                styles.newBtn,
                { backgroundColor: Brand.colors.primary },
                pressed && { opacity: 0.85 },
              ]}>
              <SymbolView
                name={{ ios: 'plus', android: 'add', web: 'add' }}
                size={15}
                tintColor={Brand.colors.primaryForeground}
              />
              <Text style={styles.newBtnText}>New</Text>
            </Pressable>
          </View>
        </View>
      </View>

      {/* 9:16 Vertical Snap-Scroll Reels Stage */}
      <View
        style={styles.stageWrap}
        onLayout={(e) => {
          const h = Math.floor(e.nativeEvent.layout.height);
          if (h > 120) setViewportHeight(h);
        }}>
        {loading && items.length === 0 ? (
          <View style={styles.centered}>
            <ActivityIndicator color={Brand.colors.primary} size="large" />
          </View>
        ) : error && items.length === 0 ? (
          <View style={styles.centered}>
            <Text style={[styles.emptyTitle, { color: theme.error }]}>{error}</Text>
            <Pressable
              onPress={() => void fetchStatuses(onlyMine)}
              style={[styles.retryBtn, { borderColor: theme.border }]}>
              <Text style={[styles.retryText, { color: theme.text }]}>Retry</Text>
            </Pressable>
          </View>
        ) : (
          <FlatList
            data={items}
            keyExtractor={(item) => item.id}
            pagingEnabled
            decelerationRate="fast"
            snapToAlignment="start"
            showsVerticalScrollIndicator={false}
            onEndReached={() => void handleLoadMore()}
            onEndReachedThreshold={0.4}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => void fetchStatuses(onlyMine, true)}
                tintColor={Brand.colors.primary}
              />
            }
            ListEmptyComponent={
              <View style={[styles.centered, { height: viewportHeight }]}>
                <Text style={[styles.emptyTitle, { color: theme.text }]}>
                  {onlyMine ? 'No active statuses' : 'No statuses to discover'}
                </Text>
                <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
                  {onlyMine
                    ? 'Tap New above to share a Status that lasts 24 hours.'
                    : 'Status updates from other Callink users will appear here.'}
                </Text>
              </View>
            }
            ListFooterComponent={
              loadingMore ? (
                <View style={{ paddingVertical: 16 }}>
                  <ActivityIndicator color={Brand.colors.primary} />
                </View>
              ) : undefined
            }
            renderItem={({ item }) => {
              const isMine = item.userId === currentUserId;
              const mediaUrl = resolveStatusMediaUrl(item.imageUrl);
              const textBg = item.backgroundColor || '#17232C';
              const textFg = getContrastTextColor(textBg);

              return (
                <View style={[styles.reelSlide, { height: viewportHeight }]}>
                  <View style={styles.reelCard}>
                    {item.type === 'text' ? (
                      <View
                        style={[
                          styles.textStage,
                          { backgroundColor: textBg },
                        ]}>
                        <Text
                          style={[
                            styles.reelTextBody,
                            {
                              color: textFg,
                              fontSize:
                                (item.textContent?.length ?? 0) <= 80
                                  ? 24
                                  : (item.textContent?.length ?? 0) <= 220
                                    ? 19
                                    : 16,
                            },
                          ]}>
                          {item.textContent}
                        </Text>
                      </View>
                    ) : mediaUrl ? (
                      <Image
                        source={{ uri: mediaUrl }}
                        style={styles.reelMedia}
                        contentFit="contain"
                      />
                    ) : (
                      <View style={styles.videoPlaceholder}>
                        <SymbolView
                          name={{ ios: 'video.fill', android: 'videocam', web: 'videocam' }}
                          size={44}
                          tintColor={Brand.colors.primary}
                        />
                        <Text style={styles.videoPlaceholderText}>
                          {item.textContent || 'Video Status'}
                        </Text>
                      </View>
                    )}

                    {/* Bottom Scrim + Author Metadata */}
                    <View style={styles.bottomOverlay} pointerEvents="box-none">
                      <View style={styles.authorBlock}>
                        <View style={styles.authorRow}>
                          <AvatarBadge
                            uri={item.author.avatarUrl}
                            name={item.author.name}
                            size={36}
                          />
                          <View style={styles.authorMeta}>
                            <Text numberOfLines={1} style={styles.authorName}>
                              {item.author.name}
                            </Text>
                            <Text numberOfLines={1} style={styles.authorSub}>
                              @{item.author.username} · {formatRelativeTime(item.createdAt)}
                            </Text>
                          </View>
                        </View>
                        {item.type !== 'text' && item.textContent ? (
                          <Text numberOfLines={3} style={styles.captionText}>
                            {item.textContent}
                          </Text>
                        ) : null}
                      </View>

                      {/* Bottom-right Three-dot Menu */}
                      <Pressable
                        accessibilityLabel="Status options"
                        onPress={() => setMenuTarget(item)}
                        style={styles.circleActionBtn}>
                        <SymbolView
                          name={{ ios: 'ellipsis', android: 'more_vert', web: 'more_vert' }}
                          size={18}
                          tintColor="#FFFFFF"
                        />
                      </Pressable>
                    </View>

                    {/* TikTok-style Right-Side Vertical Action Rail */}
                    <View style={styles.rightRail}>
                      <View style={styles.railActionWrap}>
                        <Pressable
                          accessibilityLabel={item.reactedByMe ? 'Unlike status' : 'Like status'}
                          onPress={() => void handleToggleLike(item)}
                          style={styles.circleActionBtn}>
                          {item.reactedByMe ? (
                            <FilledHeartIcon size={22} color="#F43F5E" />
                          ) : (
                            <SymbolView
                              name={{
                                ios: 'heart',
                                android: 'favorite_border',
                                web: 'favorite_border',
                              }}
                              size={22}
                              tintColor="#FFFFFF"
                            />
                          )}
                        </Pressable>
                        <Text style={styles.railCount}>{item.reactionCount ?? 0}</Text>
                      </View>

                      {!isMine && !onlyMine ? (
                        <Pressable
                          accessibilityLabel={`Chat with ${item.author.name}`}
                          onPress={() => onOpenChatWithUser(item.author.id)}
                          style={styles.circleActionBtn}>
                          <SymbolView
                            name={{ ios: 'bubble.left.fill', android: 'chat', web: 'chat' }}
                            size={20}
                            tintColor="#FFFFFF"
                          />
                        </Pressable>
                      ) : null}

                      <Pressable
                        accessibilityLabel="Share status"
                        onPress={() => setShareTarget(item)}
                        style={styles.circleActionBtn}>
                        <SymbolView
                          name={{ ios: 'arrowshape.turn.up.right.fill', android: 'share', web: 'share' }}
                          size={20}
                          tintColor="#FFFFFF"
                        />
                      </Pressable>
                    </View>
                  </View>
                </View>
              );
            }}
          />
        )}
      </View>

      {/* Three-dot Menu Modal */}
      <Modal
        visible={Boolean(menuTarget)}
        animationType="fade"
        transparent
        onRequestClose={() => setMenuTarget(null)}>
        <Pressable style={styles.menuBackdrop} onPress={() => setMenuTarget(null)}>
          {menuTarget ? (
            <View
              style={[
                styles.menuCard,
                { backgroundColor: theme.card, borderColor: theme.border },
              ]}>
              <Pressable
                onPress={() => {
                  const t = menuTarget;
                  setMenuTarget(null);
                  setShareTarget(t);
                }}
                style={styles.menuItem}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  Share Status
                </Text>
              </Pressable>
              {menuTarget.userId === currentUserId ? (
                <Pressable
                  onPress={() => {
                    const t = menuTarget;
                    setMenuTarget(null);
                    confirmDelete(t);
                  }}
                  style={styles.menuItem}>
                  <Text style={[styles.menuItemText, { color: theme.error }]}>
                    Delete Status
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </Pressable>
      </Modal>

      {/* Share Status Modal */}
      <ShareStatusModal
        visible={Boolean(shareTarget)}
        status={shareTarget}
        chats={chats}
        onClose={() => setShareTarget(null)}
      />

      {/* Text & Image Status Composer Modal */}
      <Modal
        visible={composerOpen}
        animationType="slide"
        transparent
        onRequestClose={() => {
          if (!posting) setComposerOpen(false);
        }}>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.card, borderColor: theme.border },
            ]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>New Status</Text>
              <Pressable
                disabled={posting}
                onPress={() => setComposerOpen(false)}
                hitSlop={8}>
                <SymbolView
                  name={{ ios: 'xmark', android: 'close', web: 'close' }}
                  size={20}
                  tintColor={theme.textSecondary}
                />
              </Pressable>
            </View>

            {pickedImage ? (
              <View style={styles.pickedWrap}>
                <Image
                  source={{ uri: pickedImage.uri }}
                  style={styles.pickedPreview}
                  contentFit="contain"
                />
                <Pressable
                  onPress={() => setPickedImage(null)}
                  style={styles.removeImgBtn}>
                  <SymbolView
                    name={{ ios: 'xmark', android: 'close', web: 'close' }}
                    size={16}
                    tintColor="#FFFFFF"
                  />
                </Pressable>
              </View>
            ) : null}

            {pickedVideo ? (
              <View
                style={[
                  styles.pickedVideoCard,
                  { backgroundColor: theme.backgroundElement, borderColor: theme.border },
                ]}>
                <SymbolView
                  name={{ ios: 'video.fill', android: 'videocam', web: 'videocam' }}
                  size={24}
                  tintColor={Brand.colors.primaryRing}
                />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={[styles.pickedVideoName, { color: theme.text }]}>
                    {pickedVideo.fileName}
                  </Text>
                  <Text style={[styles.pickedVideoMeta, { color: theme.textSecondary }]}>
                    {pickedVideo.durationSeconds}s ·{' '}
                    {(pickedVideo.byteSize / (1024 * 1024)).toFixed(1)} MB
                  </Text>
                </View>
                <Pressable onPress={() => setPickedVideo(null)} hitSlop={8}>
                  <SymbolView
                    name={{ ios: 'xmark', android: 'close', web: 'close' }}
                    size={18}
                    tintColor={theme.textSecondary}
                  />
                </Pressable>
              </View>
            ) : null}

            <View
              style={[
                styles.composerPreview,
                !isMediaMode && { backgroundColor: bgColor },
                isMediaMode && {
                  backgroundColor: theme.backgroundElement,
                  minHeight: 76,
                },
              ]}>
              <TextInput
                multiline
                maxLength={maxChars}
                placeholder={
                  isMediaMode ? 'Add a caption (optional)...' : "Share what's on your mind..."
                }
                placeholderTextColor={
                  isMediaMode ? theme.textSecondary : 'rgba(255,255,255,0.65)'
                }
                value={textContent}
                onChangeText={setTextContent}
                style={[
                  styles.composerInput,
                  {
                    color: isMediaMode ? theme.text : getContrastTextColor(bgColor),
                    minHeight: isMediaMode ? 54 : 110,
                  },
                ]}
              />
            </View>

            {!isMediaMode ? (
              <View style={styles.swatchRow}>
                {STATUS_BG_COLORS.map((s) => (
                  <Pressable
                    key={s.hex}
                    accessibilityLabel={s.label}
                    onPress={() => setBgColor(s.hex)}
                    style={[
                      styles.swatch,
                      { backgroundColor: s.hex },
                      bgColor === s.hex && {
                        borderColor: Brand.colors.primary,
                        borderWidth: 2,
                      },
                    ]}
                  />
                ))}
              </View>
            ) : null}

            {posting && uploadProgress > 0 ? (
              <View style={[styles.progressTrack, { backgroundColor: theme.backgroundElement }]}>
                <View
                  style={[
                    styles.progressFill,
                    { width: `${uploadProgress}%`, backgroundColor: Brand.colors.primary },
                  ]}
                />
              </View>
            ) : null}

            <View style={styles.composerFooter}>
              <View style={styles.mediaBtns}>
                <Pressable
                  disabled={posting}
                  onPress={() => void handlePickImage()}
                  style={[
                    styles.photoBtn,
                    { backgroundColor: theme.backgroundElement, borderColor: theme.border },
                  ]}>
                  <SymbolView
                    name={{ ios: 'photo.fill', android: 'image', web: 'image' }}
                    size={16}
                    tintColor={Brand.colors.primaryRing}
                  />
                  <Text style={[styles.photoBtnText, { color: theme.text }]}>
                    {pickedImage ? 'Photo ✓' : 'Photo'}
                  </Text>
                </Pressable>

                <Pressable
                  disabled={posting || videoQuota?.remaining === 0}
                  onPress={() => void handlePickVideo()}
                  style={[
                    styles.photoBtn,
                    {
                      backgroundColor: theme.backgroundElement,
                      borderColor: theme.border,
                      opacity: videoQuota?.remaining === 0 ? 0.45 : 1,
                    },
                  ]}>
                  <SymbolView
                    name={{ ios: 'video.fill', android: 'videocam', web: 'videocam' }}
                    size={16}
                    tintColor={Brand.colors.primaryRing}
                  />
                  <Text style={[styles.photoBtnText, { color: theme.text }]}>
                    {pickedVideo ? 'Video ✓' : 'Video'}
                    {videoQuota ? ` (${videoQuota.remaining}/${videoQuota.limit})` : ''}
                  </Text>
                </Pressable>
              </View>

              <Text style={[styles.charCounter, { color: theme.textSecondary }]}>
                {textContent.length}/{maxChars}
              </Text>

              <Pressable
                disabled={(!isMediaMode && !textContent.trim()) || posting}
                onPress={() => void handlePublish()}
                style={[
                  styles.publishBtn,
                  {
                    backgroundColor: Brand.colors.primary,
                    opacity: (!isMediaMode && !textContent.trim()) || posting ? 0.5 : 1,
                  },
                ]}>
                <Text style={styles.publishText}>
                  {posting ? 'Posting…' : 'Publish'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerOuter: {
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 6,
  },
  headerPill: {
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  headerLeft: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  backBtn: {
    padding: 4,
  },
  tabGroup: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 14,
  },
  tabBtn: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  tabLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  tabUnderline: {
    backgroundColor: '#1D9BF0',
    borderRadius: 999,
    height: 3,
    marginTop: 4,
    width: 36,
  },
  headerActions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  newBtn: {
    alignItems: 'center',
    borderRadius: 999,
    flexDirection: 'row',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  newBtnText: {
    color: Brand.colors.primaryForeground,
    fontSize: 12,
    fontWeight: '700',
  },
  refreshBtn: {
    padding: 6,
  },
  stageWrap: {
    flex: 1,
  },
  centered: {
    alignItems: 'center',
    flex: 1,
    gap: 8,
    justifyContent: 'center',
    padding: 24,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  emptySub: { fontSize: 13, textAlign: 'center' },
  retryBtn: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  retryText: { fontSize: 13, fontWeight: '600' },
  reelSlide: {
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  reelCard: {
    backgroundColor: '#000000',
    borderRadius: 20,
    flex: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  textStage: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  reelTextBody: {
    fontWeight: '600',
    lineHeight: 30,
    textAlign: 'center',
  },
  reelMedia: {
    flex: 1,
    height: '100%',
    width: '100%',
  },
  videoPlaceholder: {
    alignItems: 'center',
    backgroundColor: '#0B141A',
    flex: 1,
    gap: 10,
    justifyContent: 'center',
    padding: 24,
  },
  videoPlaceholderText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  bottomOverlay: {
    alignItems: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.38)',
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    left: 0,
    padding: 14,
    position: 'absolute',
    right: 0,
  },
  authorBlock: {
    flex: 1,
    gap: 6,
    paddingRight: 12,
  },
  authorRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  authorMeta: { flex: 1, minWidth: 0 },
  authorName: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  authorSub: { color: 'rgba(255,255,255,0.78)', fontSize: 11 },
  captionText: { color: '#FFFFFF', fontSize: 13, lineHeight: 18 },
  rightRail: {
    alignItems: 'center',
    bottom: 72,
    gap: 14,
    position: 'absolute',
    right: 12,
  },
  railActionWrap: {
    alignItems: 'center',
    gap: 3,
  },
  circleActionBtn: {
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.48)',
    borderRadius: 999,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  railCount: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  menuBackdrop: {
    backgroundColor: 'rgba(0,0,0,0.45)',
    flex: 1,
    justifyContent: 'center',
    padding: 28,
  },
  menuCard: {
    borderRadius: 16,
    borderWidth: 1,
    gap: 4,
    padding: 10,
  },
  menuItem: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  menuItemText: { fontSize: 14, fontWeight: '600' },
  modalBackdrop: {
    backgroundColor: 'rgba(0,0,0,0.55)',
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    gap: 12,
    padding: 16,
  },
  modalHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  pickedWrap: {
    borderRadius: 14,
    height: 180,
    overflow: 'hidden',
    position: 'relative',
  },
  pickedPreview: {
    backgroundColor: '#000000',
    height: '100%',
    width: '100%',
  },
  removeImgBtn: {
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.65)',
    borderRadius: 999,
    height: 28,
    justifyContent: 'center',
    position: 'absolute',
    right: 8,
    top: 8,
    width: 28,
  },
  composerPreview: {
    borderRadius: 14,
    minHeight: 140,
    padding: 14,
  },
  composerInput: {
    fontSize: 15,
    fontWeight: '600',
    textAlignVertical: 'top',
  },
  swatchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  swatch: { borderRadius: 999, height: 28, width: 28 },
  progressTrack: {
    borderRadius: 999,
    height: 4,
    overflow: 'hidden',
    width: '100%',
  },
  progressFill: { height: '100%' },
  composerFooter: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'space-between',
  },
  photoBtn: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  photoBtnText: { fontSize: 12, fontWeight: '600' },
  charCounter: { fontSize: 11 },
  publishBtn: {
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  publishText: {
    color: Brand.colors.primaryForeground,
    fontSize: 13,
    fontWeight: '700',
  },
  pickedVideoCard: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  pickedVideoName: { fontSize: 13, fontWeight: '600' },
  pickedVideoMeta: { fontSize: 11 },
  mediaBtns: { alignItems: 'center', flexDirection: 'row', gap: 6 },
});
