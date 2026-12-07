import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Brand } from '@/constants/brand';
import { useTheme } from '@/hooks/use-theme';
import { useThemePreference } from '@/providers/theme-preference-provider';
import { updateMyProfile, updateMySettings } from '@/services/api/users.api';
import type { UserPrivacySettings, UserProfile } from '@/types/chat';

type SettingsModalProps = {
  visible: boolean;
  profile: UserProfile | null;
  onClose: () => void;
  onProfileUpdated: (next: UserProfile) => void;
  onSignOut: () => Promise<void>;
};

export function SettingsModal({
  visible,
  profile,
  onClose,
  onProfileUpdated,
  onSignOut,
}: SettingsModalProps) {
  const theme = useTheme();
  const themePref = useThemePreference();

  const [name, setName] = useState(profile?.name ?? '');
  const [username, setUsername] = useState(profile?.username ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [settings, setSettings] = useState<UserPrivacySettings>(
    profile?.settings ?? {
      showLastSeen: true,
      showOnlineStatus: true,
      showReadReceipts: true,
      soundsEnabled: true,
      desktopNotifications: true,
      previewText: true,
    }
  );
  const [saving, setSaving] = useState(false);

  const handleModalShow = () => {
    if (!profile) return;
    setName(profile.name);
    setUsername(profile.username);
    setBio(profile.bio || '');
    if (profile.settings) {
      setSettings(profile.settings);
    }
  };

  const handleSaveProfile = async () => {
    if (!name.trim() || !username.trim() || saving) return;
    setSaving(true);
    try {
      const updated = await updateMyProfile({
        name: name.trim(),
        username: username.trim().replace(/^@+/, ''),
        bio: bio.trim(),
      });
      onProfileUpdated(updated);
      Alert.alert('Saved', 'Your profile has been updated.');
    } catch (err) {
      Alert.alert(
        'Update failed',
        err instanceof Error ? err.message : 'Could not update profile.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSetting = async (key: keyof UserPrivacySettings, val: boolean) => {
    const next = { ...settings, [key]: val };
    setSettings(next);
    try {
      const saved = await updateMySettings({ [key]: val });
      setSettings(saved);
      if (profile) {
        onProfileUpdated({ ...profile, settings: saved });
      }
    } catch {
      setSettings(settings);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onShow={handleModalShow}
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            { backgroundColor: theme.card, borderColor: theme.border },
          ]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.text }]}>Profile & Settings</Text>
            <Pressable onPress={onClose} hitSlop={8}>
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                size={20}
                tintColor={theme.textSecondary}
              />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            <Text style={[styles.sectionTitle, { color: theme.textSecondary }]}>
              PROFILE
            </Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Display name"
              placeholderTextColor={theme.textSecondary}
              style={[
                styles.input,
                {
                  backgroundColor: theme.backgroundElement,
                  borderColor: theme.border,
                  color: theme.text,
                },
              ]}
            />
            <TextInput
              value={username}
              onChangeText={setUsername}
              placeholder="Username"
              autoCapitalize="none"
              placeholderTextColor={theme.textSecondary}
              style={[
                styles.input,
                {
                  backgroundColor: theme.backgroundElement,
                  borderColor: theme.border,
                  color: theme.text,
                },
              ]}
            />
            <TextInput
              value={bio}
              onChangeText={setBio}
              placeholder="Bio"
              placeholderTextColor={theme.textSecondary}
              style={[
                styles.input,
                {
                  backgroundColor: theme.backgroundElement,
                  borderColor: theme.border,
                  color: theme.text,
                },
              ]}
            />
            <Pressable
              disabled={saving}
              onPress={() => void handleSaveProfile()}
              style={[
                styles.saveBtn,
                { backgroundColor: Brand.colors.primary, opacity: saving ? 0.6 : 1 },
              ]}>
              <Text style={styles.saveText}>{saving ? 'Saving…' : 'Save Profile'}</Text>
            </Pressable>

            <Text style={[styles.sectionTitle, { color: theme.textSecondary, marginTop: 8 }]}>
              APPEARANCE
            </Text>
            <View style={styles.themeRow}>
              {(['system', 'light', 'dark'] as const).map((mode) => {
                const active = themePref?.preference === mode;
                return (
                  <Pressable
                    key={mode}
                    onPress={() => themePref?.setPreference(mode)}
                    style={[
                      styles.themePill,
                      {
                        backgroundColor: active
                          ? Brand.colors.primary
                          : theme.backgroundElement,
                      },
                    ]}>
                    <Text
                      style={{
                        color: active ? Brand.colors.primaryForeground : theme.text,
                        fontSize: 12,
                        fontWeight: '700',
                        textTransform: 'capitalize',
                      }}>
                      {mode}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.sectionTitle, { color: theme.textSecondary, marginTop: 8 }]}>
              PRIVACY & NOTIFICATIONS
            </Text>
            {(
              [
                ['showOnlineStatus', 'Show online status'],
                ['showLastSeen', 'Show last seen'],
                ['showReadReceipts', 'Read receipts'],
                ['soundsEnabled', 'Notification sounds'],
              ] as const
            ).map(([key, label]) => (
              <View key={key} style={styles.switchRow}>
                <Text style={[styles.switchLabel, { color: theme.text }]}>{label}</Text>
                <Switch
                  value={settings[key]}
                  onValueChange={(val) => void handleToggleSetting(key, val)}
                  trackColor={{ true: Brand.colors.primary, false: theme.border }}
                />
              </View>
            ))}

            <Pressable
              onPress={() => {
                onClose();
                void onSignOut();
              }}
              style={[styles.signOutBtn, { borderColor: theme.error }]}>
              <Text style={[styles.signOutText, { color: theme.error }]}>Sign out</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: 'rgba(0,0,0,0.5)',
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
    marginBottom: 12,
  },
  title: { fontSize: 18, fontWeight: '700' },
  body: { gap: 10, paddingBottom: 20 },
  sectionTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    fontSize: 14,
    height: 42,
    paddingHorizontal: 12,
  },
  saveBtn: {
    alignItems: 'center',
    borderRadius: 12,
    paddingVertical: 11,
  },
  saveText: {
    color: Brand.colors.primaryForeground,
    fontSize: 14,
    fontWeight: '700',
  },
  themeRow: { flexDirection: 'row', gap: 8 },
  themePill: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  switchRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  switchLabel: { fontSize: 14, fontWeight: '500' },
  signOutBtn: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 12,
    paddingVertical: 12,
  },
  signOutText: { fontSize: 14, fontWeight: '700' },
});
