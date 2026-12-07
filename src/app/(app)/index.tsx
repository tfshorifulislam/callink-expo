import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CallinkLogo } from '@/components/brand/callink-logo';
import { Brand } from '@/constants/brand';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/providers/auth-provider';

export default function HomeScreen() {
  const { session, signOut } = useAuth();
  const theme = useTheme();
  const name = session?.user.name?.trim();
  const greeting = name ? `Hi, ${name.split(' ')[0]}` : 'Welcome back';

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <CallinkLogo
            size={32}
            showWordmark
            wordmarkColor={theme.text}
            wordmarkSize={22}
          />

          <Pressable
            accessibilityLabel="Sign out"
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              void signOut();
            }}
            style={({ pressed }) => [
              styles.signOut,
              { borderColor: theme.backgroundSelected },
              pressed && styles.pressed,
            ]}>
            <Text style={[styles.signOutText, { color: theme.textSecondary }]}>Sign out</Text>
          </Pressable>
        </View>

        <View style={styles.content}>
          <View style={[styles.iconWrap, { backgroundColor: theme.backgroundElement }]}>
            <SymbolView
              name={{
                ios: 'bubble.left.and.bubble.right.fill',
                android: 'chat',
                web: 'chat',
              }}
              size={40}
              tintColor={Brand.colors.primary}
            />
          </View>
          <Text style={[styles.title, { color: theme.text }]}>{greeting}</Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            Your conversations will appear here.
          </Text>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    paddingHorizontal: 24,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 8,
  },
  signOut: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  signOutText: {
    fontSize: 13,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.6,
  },
  content: {
    alignItems: 'center',
    flex: 1,
    gap: 14,
    justifyContent: 'center',
    paddingBottom: 48,
  },
  iconWrap: {
    alignItems: 'center',
    borderRadius: 28,
    height: 88,
    justifyContent: 'center',
    marginBottom: 6,
    width: 88,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 22,
    maxWidth: 280,
    textAlign: 'center',
  },
});
