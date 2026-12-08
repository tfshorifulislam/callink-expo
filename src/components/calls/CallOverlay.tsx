import { SymbolView } from 'expo-symbols';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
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

function statusText(
  state: string,
  isRecipientRinging: boolean,
  peerDisconnected: boolean,
  elapsedSeconds: number,
  endReason: string | null
): string {
  switch (state) {
    case 'calling':
      return isRecipientRinging ? 'Ringing…' : 'Calling…';
    case 'ringing':
      return 'Incoming call';
    case 'connecting':
      return 'Connecting…';
    case 'connected':
      return peerDisconnected ? 'Reconnecting…' : formatDuration(elapsedSeconds);
    case 'ended':
      return endReason ?? 'Call ended';
    default:
      return '';
  }
}

export function CallOverlay() {
  const directState = useCallStore((s) => s.directState);
  const activeCall = useCallStore((s) => s.activeCall);
  const remotePeer = useCallStore((s) => s.remotePeer);
  const room = useCallStore((s) => s.room);
  const isRecipientRinging = useCallStore((s) => s.isRecipientRinging);
  const peerDisconnected = useCallStore((s) => s.peerDisconnected);
  const directEndReason = useCallStore((s) => s.directEndReason);
  const directError = useCallStore((s) => s.directError);
  const elapsedSeconds = useCallStore((s) => s.elapsedSeconds);
  const acceptIncomingCall = useCallStore((s) => s.acceptIncomingCall);
  const rejectIncomingCall = useCallStore((s) => s.rejectIncomingCall);
  const endCall = useCallStore((s) => s.endCall);
  const handleRoomConnected = useCallStore((s) => s.handleRoomConnected);
  const handleRoomDisconnected = useCallStore((s) => s.handleRoomDisconnected);
  const handleRoomError = useCallStore((s) => s.handleRoomError);

  if (directState === 'idle') {
    return null;
  }

  const isIncoming = directState === 'ringing';
  const hasRoom =
    Boolean(room) &&
    (directState === 'connecting' || directState === 'connected');
  const peerName =
    remotePeer?.name ??
    activeCall?.receiver?.name ??
    activeCall?.caller?.name ??
    'Callink user';
  const peerAvatarUrl =
    remotePeer?.avatarUrl ??
    activeCall?.receiver?.avatarUrl ??
    activeCall?.caller?.avatarUrl ??
    null;
  const label = statusText(
    directState,
    isRecipientRinging,
    peerDisconnected,
    elapsedSeconds,
    directEndReason
  );

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (isIncoming) {
          void rejectIncomingCall();
        } else {
          void endCall();
        }
      }}>
      <View style={styles.root}>
        {hasRoom && room ? (
          <CallRoomStage
            credential={room}
            callType={activeCall?.callType ?? 'audio'}
            variant="direct"
            currentUserId={activeCall?.callerId ?? ''}
            peerName={peerName}
            peerAvatarUrl={peerAvatarUrl}
            statusText={label}
            elapsedSeconds={elapsedSeconds}
            onConnected={handleRoomConnected}
            onDisconnected={handleRoomDisconnected}
            onError={handleRoomError}
            onLeave={() => void endCall()}
          />
        ) : (
          <SafeAreaView style={styles.placeholder} edges={['top', 'bottom']}>
            <View style={styles.center}>
              <AvatarBadge uri={peerAvatarUrl} name={peerName} size={128} />
              <Text style={styles.name}>{peerName}</Text>
              <Text style={styles.subtitle}>
                {isIncoming
                  ? `Incoming ${
                      activeCall?.callType === 'video' ? 'video' : 'audio'
                    } call`
                  : label}
              </Text>
              {directError ? (
                <Text style={styles.error}>{directError}</Text>
              ) : null}
            </View>

            {isIncoming ? (
              <View style={styles.incomingActions}>
                <View style={styles.actionColumn}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Decline call"
                    onPress={() => void rejectIncomingCall()}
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
                    accessibilityLabel="Accept call"
                    onPress={() => void acceptIncomingCall()}
                    style={({ pressed }) => [
                      styles.circleButton,
                      styles.acceptButton,
                      pressed && styles.pressed,
                    ]}>
                    <SymbolView
                      name={{
                        ios: 'phone.fill',
                        android: 'call',
                        web: 'call',
                      }}
                      size={28}
                      tintColor="#17232C"
                    />
                  </Pressable>
                  <Text style={styles.actionLabel}>Accept</Text>
                </View>
              </View>
            ) : directState === 'ended' ? (
              <View style={styles.endedWrap}>
                <Text style={styles.endedText}>{directEndReason}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close call screen"
                  onPress={() => void endCall()}
                  style={({ pressed }) => [
                    styles.doneButton,
                    pressed && styles.pressed,
                  ]}>
                  <Text style={styles.doneText}>Done</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.incomingActions}>
                <View style={styles.actionColumn}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Cancel call"
                    onPress={() => void endCall()}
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
                  <Text style={styles.actionLabel}>Cancel</Text>
                </View>
              </View>
            )}
          </SafeAreaView>
        )}
      </View>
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
  incomingActions: {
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
