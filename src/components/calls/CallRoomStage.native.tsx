import {
  AudioSession,
  LiveKitRoom,
  VideoTrack,
  isTrackReference,
  registerGlobals,
  useLocalParticipant,
  useParticipants,
  useSpeakingParticipants,
  useTracks,
} from '@livekit/react-native';
import { LocalVideoTrack, Track, VideoPresets } from 'livekit-client';
import { useKeepAwake } from 'expo-keep-awake';
import { SymbolView } from 'expo-symbols';
import type { ComponentProps } from 'react';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { AvatarBadge } from '@/components/home/AvatarBadge';
import type { CallRoomStageProps } from './roomStageTypes';

registerGlobals();

type ParticipantLike = {
  identity: string;
  name?: string;
  metadata?: string;
  isMicrophoneEnabled?: boolean;
  isCameraEnabled?: boolean;
};

function parseParticipantMeta(participant: ParticipantLike): {
  name: string;
  avatarUrl: string | null;
} {
  try {
    const meta = participant.metadata
      ? (JSON.parse(participant.metadata) as {
          name?: string;
          avatarUrl?: string | null;
        })
      : null;
    return {
      name: meta?.name || participant.name || 'Callink user',
      avatarUrl: meta?.avatarUrl ?? null,
    };
  } catch {
    return {
      name: participant.name || 'Callink user',
      avatarUrl: null,
    };
  }
}

function ControlButton({
  icon,
  label,
  active,
  danger,
  onPress,
}: {
  icon: ComponentProps<typeof SymbolView>['name'];
  label: string;
  active?: boolean;
  danger?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.controlButton,
        {
          backgroundColor: danger
            ? '#E5484D'
            : active
              ? 'rgba(255,255,255,0.92)'
              : 'rgba(255,255,255,0.16)',
          opacity: pressed ? 0.7 : 1,
        },
      ]}>
      <SymbolView
        name={icon}
        size={22}
        tintColor={
          danger
            ? '#FFFFFF'
            : active
              ? '#17232C'
              : '#FFFFFF'
        }
      />
    </Pressable>
  );
}

function Controls({
  callType,
  showCamera,
  controlsEnabled,
  onLeave,
  onEndForAll,
  isHost,
  participantCount,
}: {
  callType: 'audio' | 'video';
  showCamera: boolean;
  controlsEnabled: boolean;
  onLeave: () => void;
  onEndForAll?: () => void;
  isHost?: boolean;
  participantCount: number;
}) {
  const { isMicrophoneEnabled, isCameraEnabled, localParticipant, cameraTrack } =
    useLocalParticipant();
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [busy, setBusy] = useState(false);

  const toggleMute = async () => {
    if (!controlsEnabled || busy) return;
    setBusy(true);
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
    } finally {
      setBusy(false);
    }
  };

  const toggleCamera = async () => {
    if (!controlsEnabled || busy || !showCamera) return;
    setBusy(true);
    try {
      await localParticipant.setCameraEnabled(!isCameraEnabled, {
        facingMode,
        resolution: VideoPresets.h720.resolution,
      });
    } finally {
      setBusy(false);
    }
  };

  const flipCamera = async () => {
    if (busy) return;
    const next = facingMode === 'user' ? 'environment' : 'user';
    const track = cameraTrack?.track;
    setBusy(true);
    try {
      if (track instanceof LocalVideoTrack) {
        await track.restartTrack({
          facingMode: next,
          resolution: VideoPresets.h720.resolution,
        });
      }
      setFacingMode(next);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.controls}>
      <ControlButton
        icon={{
          ios: isMicrophoneEnabled ? 'mic.fill' : 'mic.slash.fill',
          android: isMicrophoneEnabled ? 'mic' : 'mic_off',
          web: isMicrophoneEnabled ? 'mic' : 'mic_off',
        }}
        label={isMicrophoneEnabled ? 'Mute microphone' : 'Unmute microphone'}
        active={!isMicrophoneEnabled}
        onPress={() => void toggleMute()}
      />
      {showCamera ? (
        <>
          <ControlButton
            icon={{
              ios: isCameraEnabled ? 'video.fill' : 'video.slash.fill',
              android: isCameraEnabled ? 'videocam' : 'videocam_off',
              web: isCameraEnabled ? 'videocam' : 'videocam_off',
            }}
            label={isCameraEnabled ? 'Turn camera off' : 'Turn camera on'}
            active={!isCameraEnabled}
            onPress={() => void toggleCamera()}
          />
          <ControlButton
            icon={{
              ios: 'camera.rotate',
              android: 'cameraswitch',
              web: 'cameraswitch',
            }}
            label="Switch camera"
            onPress={() => void flipCamera()}
          />
        </>
      ) : null}
      <ControlButton
        icon={{ ios: 'phone.down.fill', android: 'call_end', web: 'call_end' }}
        label={callType === 'video' ? 'End video call' : 'End audio call'}
        danger
        onPress={onLeave}
      />
      {isHost && onEndForAll && participantCount > 1 ? (
        <Pressable
          onPress={onEndForAll}
          style={({ pressed }) => [
            styles.endAllButton,
            { opacity: pressed ? 0.7 : 1 },
          ]}>
          <Text style={styles.endAllText}>End for all</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function DirectStage({
  props,
  localIdentity,
}: {
  props: CallRoomStageProps;
  localIdentity: string;
}) {
  const cameraTracks = useTracks([Track.Source.Camera]);
  const remoteCamera = cameraTracks.find(
    (ref) => isTrackReference(ref) && ref.participant.identity !== localIdentity
  );
  const localCamera = cameraTracks.find(
    (ref) => isTrackReference(ref) && ref.participant.identity === localIdentity
  );
  const showVideo =
    props.callType === 'video' && isTrackReference(remoteCamera);

  return (
    <View style={styles.fill}>
      {showVideo && isTrackReference(remoteCamera) ? (
        <VideoTrack
          trackRef={remoteCamera}
          style={StyleSheet.absoluteFill}
          objectFit="cover"
        />
      ) : (
        <View style={styles.audioStage}>
          <AvatarBadge
            uri={props.peerAvatarUrl ?? null}
            name={props.peerName}
            size={124}
          />
          <Text style={styles.peerName}>{props.peerName}</Text>
          <Text style={styles.statusText}>{props.statusText}</Text>
        </View>
      )}

      <View style={styles.topBar}>
        <Text style={styles.topName} numberOfLines={1}>
          {props.peerName}
        </Text>
        <Text style={styles.topStatus}>{props.statusText}</Text>
      </View>

      {props.callType === 'video' && isTrackReference(localCamera) ? (
        <View style={styles.localPip}>
          <VideoTrack
            trackRef={localCamera}
            style={styles.fill}
            objectFit="cover"
            mirror
          />
        </View>
      ) : null}

      <Controls
        callType={props.callType}
        showCamera={props.callType === 'video'}
        controlsEnabled
        onLeave={props.onLeave}
        participantCount={2}
      />
    </View>
  );
}

function GroupStage({ props }: { props: CallRoomStageProps }) {
  const participants = useParticipants();
  const speaking = useSpeakingParticipants();
  const cameraTracks = useTracks([Track.Source.Camera]);

  const cameraByParticipant = useMemo(() => {
    const map = new Map<string, (typeof cameraTracks)[number]>();
    for (const ref of cameraTracks) {
      if (isTrackReference(ref)) {
        map.set(ref.participant.identity, ref);
      }
    }
    return map;
  }, [cameraTracks]);

  const speakingIds = useMemo(
    () => new Set(speaking.map((p) => p.identity)),
    [speaking]
  );

  const columns = participants.length <= 1 ? 1 : participants.length <= 4 ? 2 : 3;

  return (
    <View style={styles.fill}>
      <View style={styles.topBar}>
        <View style={styles.groupTitleWrap}>
          <Text style={styles.topName} numberOfLines={1}>
            {props.groupSummary?.conversationName ?? 'Group call'}
          </Text>
          <Text style={styles.topStatus}>
            {props.statusText} · {participants.length} in call
          </Text>
        </View>
      </View>

      <View style={styles.grid}>
        {participants.map((participant) => {
          const meta = parseParticipantMeta(participant);
          const cameraRef = cameraByParticipant.get(participant.identity);
          const isLocal = participant.identity === props.currentUserId;
          const isSpeaking = speakingIds.has(participant.identity);

          return (
            <View
              key={participant.identity}
              style={[
                styles.tile,
                { width: `${100 / columns}%` },
                isSpeaking && styles.tileSpeaking,
              ]}>
              {cameraRef ? (
                <VideoTrack
                  trackRef={cameraRef}
                  style={StyleSheet.absoluteFill}
                  objectFit="cover"
                  mirror={isLocal}
                />
              ) : (
                <View style={styles.tileAvatar}>
                  <AvatarBadge
                    uri={meta.avatarUrl}
                    name={meta.name}
                    size={64}
                  />
                </View>
              )}
              <View style={styles.tileFooter}>
                <Text style={styles.tileName} numberOfLines={1}>
                  {isLocal ? 'You' : meta.name}
                </Text>
                {participant.isMicrophoneEnabled === false ? (
                  <SymbolView
                    name={{
                      ios: 'mic.slash.fill',
                      android: 'mic_off',
                      web: 'mic_off',
                    }}
                    size={14}
                    tintColor="#FFFFFF"
                  />
                ) : null}
              </View>
            </View>
          );
        })}
      </View>

      <Controls
        callType={props.callType}
        showCamera={props.callType === 'video'}
        controlsEnabled
        onLeave={props.onLeave}
        onEndForAll={props.onEndForAll}
        isHost={props.isHost}
        participantCount={participants.length}
      />
    </View>
  );
}

function StageContent(props: CallRoomStageProps) {
  const { localParticipant } = useLocalParticipant();

  return props.variant === 'direct' ? (
    <DirectStage props={props} localIdentity={localParticipant.identity} />
  ) : (
    <GroupStage props={props} />
  );
}

export function CallRoomStage(props: CallRoomStageProps) {
  const [audioReady, setAudioReady] = useState(false);
  useKeepAwake();

  useEffect(() => {
    let cancelled = false;
    void AudioSession.startAudioSession()
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setAudioReady(true);
      });

    return () => {
      cancelled = true;
      void AudioSession.stopAudioSession().catch(() => {});
    };
  }, []);

  if (!audioReady) {
    return (
      <View style={[styles.fill, styles.loading]}>
        <ActivityIndicator color="#FFFFFF" />
      </View>
    );
  }

  return (
    <View style={styles.fill}>
      <LiveKitRoom
        serverUrl={props.credential.livekitUrl}
        token={props.credential.token}
        connect
        audio={{
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        }}
        video={
          props.callType === 'video'
            ? {
                facingMode: 'user',
                resolution: VideoPresets.h720.resolution,
              }
            : false
        }
        options={{
          adaptiveStream: true,
          dynacast: true,
          stopLocalTrackOnUnpublish: true,
        }}
        onConnected={props.onConnected}
        onDisconnected={props.onDisconnected}
        onError={(error) => props.onError(error.message || 'Call failed')}>
        <StageContent {...props} />
      </LiveKitRoom>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    backgroundColor: '#0B141A',
  },
  loading: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  audioStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingHorizontal: 24,
  },
  peerName: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '700',
  },
  statusText: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 14,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingTop: 54,
    paddingHorizontal: 20,
    paddingBottom: 16,
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  groupTitleWrap: {
    gap: 2,
  },
  topName: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
  },
  topStatus: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 13,
  },
  localPip: {
    position: 'absolute',
    right: 16,
    bottom: 150,
    width: 110,
    height: 160,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    backgroundColor: '#000000',
  },
  controls: {
    position: 'absolute',
    bottom: 38,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  controlButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  endAllButton: {
    position: 'absolute',
    right: 16,
    bottom: 66,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(229,72,77,0.9)',
  },
  endAllText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  grid: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingTop: 120,
    paddingBottom: 120,
    paddingHorizontal: 8,
    alignContent: 'center',
  },
  tile: {
    aspectRatio: 3 / 4,
    padding: 4,
  },
  tileSpeaking: {
    borderWidth: 2,
    borderColor: '#BFD535',
    borderRadius: 14,
  },
  tileAvatar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#17232C',
    borderRadius: 12,
  },
  tileFooter: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tileName: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
});
