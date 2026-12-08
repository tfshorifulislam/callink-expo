import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { AvatarBadge } from './AvatarBadge';

type BottomProfileBarProps = {
  name: string;
  username?: string;
  avatarUrl?: string | null;
  online: boolean;
  notificationsEnabled: boolean;
  onToggleNotifications: () => void;
  onOpenSettings: () => void;
};

export function BottomProfileBar({
  name,
  username,
  avatarUrl,
  online,
  notificationsEnabled,
  onToggleNotifications,
  onOpenSettings,
}: BottomProfileBarProps) {
  const theme = useTheme();

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: theme.card,
          borderTopColor: theme.border,
        },
      ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open profile and settings"
        onPress={onOpenSettings}
        style={({ pressed }) => [styles.profileArea, pressed && styles.pressed]}>
        <AvatarBadge uri={avatarUrl} name={name} size={36} online={online} />
        <View style={styles.identity}>
          <Text numberOfLines={1} style={[styles.name, { color: theme.text }]}>
            {name}
          </Text>
          <Text numberOfLines={1} style={[styles.sub, { color: theme.textSecondary }]}>
            {username ? `@${username}` : online ? 'Online' : 'Offline'}
          </Text>
        </View>
      </Pressable>

      <View style={styles.controls}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            notificationsEnabled ? 'Mute notifications' : 'Enable notifications'
          }
          onPress={onToggleNotifications}
          style={({ pressed }) => [
            styles.iconBtn,
            { backgroundColor: theme.backgroundElement },
            pressed && styles.pressed,
          ]}>
          <SymbolView
            name={{
              ios: notificationsEnabled ? 'bell.fill' : 'bell.slash.fill',
              android: notificationsEnabled ? 'notifications' : 'notifications_off',
              web: notificationsEnabled ? 'notifications' : 'notifications_off',
            }}
            size={18}
            tintColor={notificationsEnabled ? theme.text : theme.textSecondary}
          />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  profileArea: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: 10,
    minWidth: 0,
  },
  identity: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontSize: 13,
    fontWeight: '700',
  },
  sub: {
    fontSize: 11,
    fontWeight: '500',
  },
  controls: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  iconBtn: {
    alignItems: 'center',
    borderRadius: 12,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  pressed: {
    opacity: 0.7,
  },
});
