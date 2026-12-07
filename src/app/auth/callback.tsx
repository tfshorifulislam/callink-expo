import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Brand } from '@/constants/brand';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/providers/auth-provider';
import { notifyOAuthCallbackUrl } from '@/services/auth/google-auth';

export default function OAuthCallbackScreen() {
  const theme = useTheme();
  const { isAuthenticated, isSigningIn, handleOAuthCallbackUrl } = useAuth();
  const params = useLocalSearchParams<{ token?: string; error?: string }>();

  useEffect(() => {
    const token = typeof params.token === 'string' ? params.token : undefined;
    const err = typeof params.error === 'string' ? params.error : undefined;
    console.info('[CallinkAuth] /auth/callback route mounted', {
      hasToken: Boolean(token),
      error: err ?? null,
    });
    if (!token && !err) return;

    const query = new URLSearchParams();
    if (token) query.set('token', token);
    if (err) query.set('error', err);
    const callbackUrl = `callink://auth/callback?${query.toString()}`;

    const deliveredToPending = notifyOAuthCallbackUrl(callbackUrl);
    if (!deliveredToPending) {
      void handleOAuthCallbackUrl(callbackUrl);
    }
  }, [handleOAuthCallbackUrl, params.error, params.token]);

  if (isAuthenticated) {
    return <Redirect href="/" />;
  }

  if (!isSigningIn && !params.token && !params.error) {
    return <Redirect href="/login" />;
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <ActivityIndicator color={Brand.colors.primary} size="large" />
      <Text style={[styles.label, { color: theme.textSecondary }]}>
        Completing sign-in…
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    flex: 1,
    gap: 14,
    justifyContent: 'center',
    padding: 24,
  },
  label: {
    fontSize: 15,
    fontWeight: '500',
  },
});
