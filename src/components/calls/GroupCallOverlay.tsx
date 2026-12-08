import { SymbolView } from 'expo-symbols';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AvatarBadge } from '@/components/home/AvatarBadge';
import { Brand } from '@/constants/brand';
import { useCallStore } from '@/services/calls/callStore';
import { CallRoomStage } from './CallRoomStage';

function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

export function GroupCallOverlay() {
  const userId = useCallStore((s) => s.userId);
  const groupState = useCallStore((s) => s.groupState);
  const activeGroupCall = useCallStore((s) => s.activeGroupCall);
  const incomingGroupCall = useCallStore((s) => s.incomingGroupCall);
  const groupRoom = useCallStore((s) => s.groupRoom);
  const groupEndReason = useCallStore((s) => s.groupEndReason);
  const groupError = useCallStore((s) => s.groupError);
  const groupElapsedSeconds = useCallStore((s) => s.groupElapsedSeconds);
  const joinIncomingGroupCall = useCallStore((s) => s.joinIncomingGroupCall);
  const declineIncomingGroupCall = useCallStore(
    (s) => s.declineIncomingGroupCall
  );
  const leaveGroupCall = useCallStore((s) => s.leaveGroupCall);
  const endGroupCallForAll = useCallStore((s) => s.endGroupCallForAll);
  const handleGroupRoomConnected = useCallStore(
    (s) => s.handleGroupRoomConnected
  );
  const handleGroupRoomDisconnected = useCallStore(
    (s) => s.handleGroupRoomDisconnected
  );
  const handleGroupRoomError = useCallStore((s) => s.handleGroupRoomError);

  if (groupState === 'idle') {
    return null;
  }

  const summary = activeGroupCall ?? incomingGroupCall?.summary ?? null;
  const conversationName = summary?.conversationName ?? 'Group call';
  const isHost = Boolean(summary && summary.callerId === userId);
  const hasRoom =
    Boolean(groupRoom) &&
    (groupState === 'connecting' || groupState === 'connected');
  const label =
    groupState === 'ringing'
      ? 'Incoming group call'
      : groupState === 'connecting'
        ? 'Connecting…'
        : groupState === 'ended'
          ? (groupEndReason ?? 'Group call ended')
          : formatDuration(groupElapsedSeconds);

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (groupState === 'ringing') {
          declineIncomingGroupCall();
        } else {
          void leaveGroupCall();
        }
      }}>
      {hasRoom && groupRoom && summary ? (
        <View style={styles.root}>
          <CallRoomStage
            credential={groupRoom}
            callType={summary.callType}
            variant="group"
            currentUserId={userId ?? ''}
            peerName={conversationName}
            groupSummary={summary}
            isHost={isHost}
            statusText={label}
            elapsedSeconds={groupElapsedSeconds}
            onConnected={handleGroupRoomConnected}
            onDisconnected={handleGroupRoomDisconnected}
            onError={handleGroupRoomError}
            onLeave={() => void leaveGroupCall()}
            onEndForAll={() => void endGroupCallForAll()}
          />
        </View>
      ) : (
        <View style={styles.root}>
          <SafeAreaView style={styles.placeholder} edges={['top', 'bottom']}>
            <View style={styles.center}>
              <AvatarBadge name={conversationName} size={128} isGroup />
              <Text style={styles.name}>{conversationName}</Text>
              <Text style={styles.subtitle}>
                {groupState === 'ringing' && incomingGroupCall
                  ? `Started by ${incomingGroupCall.caller.name} · ${
                      incomingGroupCall.summary.participantCount
                    } in call`
                  : label}
              </Text>
              {groupError ? (
                <Text style={styles.error}>{groupError}</Text>
              ) : null}
            </View>

            {groupState === 'ringing' ? (
              <View style={styles.actions}>
                <View style={styles.actionColumn}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Decline group call"
                    onPress={declineIncomingGroupCall}
                    style={({ pressed }) => [
                      styles.circleButton,
                      styles.declineButton,
                      pressed && styles.pressed,
                    ]}>
                    <SymbolView
                      name={{
                        ios: 'phone.down.fill',
                        android: 'call_end',
                        web: 'call_end',
                      }}
                      size={28}
                      tintColor="#FFFFFF"
                    />
                  </Pressable>
                  <Text style={styles.actionLabel}>Decline</Text>
                </View>
                <View style={styles.actionColumn}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Join group call"
                    onPress={() => void joinIncomingGroupCall()}
                    style={({ pressed }) => [
                      styles.circleButton,
                      styles.acceptButton,
                      pressed && styles.pressed,
                    ]}>
                    <SymbolView
                      name={{
                        ios: 'video.fill',
                        android: 'videocam',
                        web: 'videocam',
                      }}
                      size={28}
                      tintColor="#17232C"
                    />
                  </Pressable>
                  <Text style={styles.actionLabel}>Join</Text>
                </View>
              </View>
            ) : groupState === 'ended' ? (
              <View style={styles.endedWrap}>
                <Text style={styles.endedText}>{groupEndReason}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close group call screen"
                  onPress={() => void leaveGroupCall()}
                  style={({ pressed }) => [
                    styles.doneButton,
                    pressed && styles.pressed,
                  ]}>
                  <Text style={styles.doneText}>Done</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.actions}>
                <View style={styles.actionColumn}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Leave group call"
                    onPress={() => void leaveGroupCall()}
                    style={({ pressed }) => [
                      styles.circleButton,
                      styles.declineButton,
                      pressed && styles.pressed,
                    ]}>
                    <SymbolView
                      name={{
                        ios: 'phone.down.fill',
                        android: 'call_end',
                        web: 'call_end',
                      }}
                      size={28}
                      tintColor="#FFFFFF"
                    />
                  </Pressable>
                  <Text style={styles.actionLabel}>Leave</Text>
                </View>
              </View>
            )}
          </SafeAreaView>
        </View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0B141A',
  },
  placeholder: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 32,
    paddingVertical: 36,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  name: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 15,
    textAlign: 'center',
  },
  error: {
    color: Brand.colors.errorDark,
    fontSize: 13,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    alignItems: 'flex-end',
    paddingBottom: 12,
  },
  actionColumn: {
    alignItems: 'center',
    gap: 8,
  },
  circleButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineButton: {
    backgroundColor: '#E5484D',
  },
  acceptButton: {
    backgroundColor: Brand.colors.primary,
  },
  pressed: {
    opacity: 0.7,
  },
  actionLabel: {
    color: 'rgba(255,255,255,0.86)',
    fontSize: 13,
    fontWeight: '600',
  },
  endedWrap: {
    alignItems: 'center',
    gap: 16,
    paddingBottom: 24,
  },
  endedText: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 15,
  },
  doneButton: {
    paddingHorizontal: 28,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  doneText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
