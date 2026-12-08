import * as Linking from 'expo-linking';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { Platform } from 'react-native';

import {
  registerApiTokenGetter,
  registerUnauthorizedHandler,
} from '@/services/api/client';
import { clearUserChatCache } from '@/services/cache/chat-cache';
import {
  completeOAuthFromCallbackUrl,
  fetchCurrentUser,
  isAuthCallbackUrl,
  logoutFromServer,
  signInWithGoogle as requestGoogleSignIn,
} from '@/services/auth/google-auth';
import { clearStoredSession, loadStoredSession, saveStoredSession } from '@/services/auth/session';
import { disconnectMobileSocket } from '@/services/socket';
import type { AuthSession, AuthStatus } from '@/types/auth';
import { AuthError } from '@/types/auth';

type AuthContextValue = {
  status: AuthStatus;
  session: AuthSession | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isSigningIn: boolean;
  error: string | null;
  signInWithGoogle: () => Promise<void>;
  handleOAuthCallbackUrl: (url: string) => Promise<void>;
  signOut: () => Promise<void>;
  clearError: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function getAuthErrorMessage(caught: unknown): string {
  if (caught instanceof AuthError) {
    return caught.message;
  }

  return 'We couldn’t complete sign-in. Please try again.';
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signingInRef = useRef(false);
  const handledCallbackUrlsRef = useRef<Set<string>>(new Set());
  const accessTokenRef = useRef<string | null>(null);

  useEffect(() => {
    accessTokenRef.current = session?.accessToken ?? null;
  }, [session?.accessToken]);

  useEffect(() => {
    registerApiTokenGetter(() => accessTokenRef.current);
    registerUnauthorizedHandler(() => {
      const uid = session?.user.id;
      accessTokenRef.current = null;
      disconnectMobileSocket();
      void clearStoredSession().catch(() => {});
      if (uid) void clearUserChatCache(uid);
      if (Platform.OS !== 'web') {
        void import('@/services/notifications/push')
          .then(({ forgetPushNotificationsAsync }) =>
            forgetPushNotificationsAsync()
          )
          .catch(() => {});
      }
      setSession(null);
      setStatus('unauthenticated');
    });
  }, [session?.user.id]);

  useEffect(() => {
    let isMounted = true;

    async function restoreSession() {
      try {
        const storedSession = await loadStoredSession();

        if (!isMounted) {
          return;
        }

        if (!storedSession) {
          setSession(null);
          setStatus('unauthenticated');
          return;
        }

        accessTokenRef.current = storedSession.accessToken;
        setSession(storedSession);
        setStatus('authenticated');

        // Verify stored token against callink-server in background
        try {
          const { user } = await fetchCurrentUser(storedSession.accessToken);
          if (!isMounted) return;
          const refreshedSession: AuthSession = {
            ...storedSession,
            user,
          };
          await saveStoredSession(refreshedSession);
          if (isMounted) {
            setSession(refreshedSession);
          }
        } catch (verifyErr) {
          if (!isMounted) return;
          if (verifyErr instanceof AuthError && verifyErr.code === 'invalid_session') {
            await clearStoredSession();
            if (isMounted) {
              setSession(null);
              setStatus('unauthenticated');
            }
          }
        }
      } catch {
        if (!isMounted) {
          return;
        }

        setSession(null);
        setStatus('unauthenticated');
      }
    }

    void restoreSession();

    return () => {
      isMounted = false;
    };
  }, []);

  const persistAndActivateSession = useCallback(async (nextSession: AuthSession) => {
    await saveStoredSession(nextSession);
    console.info('[CallinkAuth] Session persisted to SecureStore', {
      userId: nextSession.user.id,
    });
    accessTokenRef.current = nextSession.accessToken;
    setSession(nextSession);
    setStatus('authenticated');
  }, []);

  const handleOAuthCallbackUrl = useCallback(
    async (url: string) => {
      if (!isAuthCallbackUrl(url)) return;
      if (signingInRef.current) return;
      if (handledCallbackUrlsRef.current.has(url)) return;
      handledCallbackUrlsRef.current.add(url);

      signingInRef.current = true;
      setError(null);
      setIsSigningIn(true);
      try {
        console.info('[CallinkAuth] Completing OAuth from deep link callback');
        const nextSession = await completeOAuthFromCallbackUrl(url);
        await persistAndActivateSession(nextSession);
      } catch (caught) {
        if (caught instanceof AuthError && caught.code === 'cancelled') {
          setError(null);
        } else {
          setError(getAuthErrorMessage(caught));
        }
      } finally {
        signingInRef.current = false;
        setIsSigningIn(false);
      }
    },
    [persistAndActivateSession]
  );

  // Recover cold-start OAuth callback if Android recreated the activity during Custom Tabs
  useEffect(() => {
    if (status !== 'unauthenticated') return;
    void Linking.getInitialURL()
      .then((initialUrl) => {
        if (isAuthCallbackUrl(initialUrl)) {
          void handleOAuthCallbackUrl(initialUrl);
        }
      })
      .catch(() => {});
  }, [handleOAuthCallbackUrl, status]);

  const signInWithGoogle = useCallback(async () => {
    if (signingInRef.current) return;
    signingInRef.current = true;
    setError(null);
    setIsSigningIn(true);

    try {
      const nextSession = await requestGoogleSignIn();
      await persistAndActivateSession(nextSession);
    } catch (caught) {
      if (caught instanceof AuthError && caught.code === 'cancelled') {
        setError(null);
      } else {
        setError(getAuthErrorMessage(caught));
      }
    } finally {
      signingInRef.current = false;
      setIsSigningIn(false);
    }
  }, [persistAndActivateSession]);

  const signOut = useCallback(async () => {
    setError(null);
    const currentToken = session?.accessToken;
    const currentUid = session?.user.id;

    try {
      if (Platform.OS !== 'web') {
        try {
          const { unregisterForPushNotificationsAsync } = await import(
            '@/services/notifications/push'
          );
          await unregisterForPushNotificationsAsync();
        } catch {
          // Non-fatal: sign-out must complete even if push cleanup fails.
        }
      }
      accessTokenRef.current = null;
      disconnectMobileSocket();
      await logoutFromServer(currentToken);
      await clearStoredSession();
      if (currentUid) {
        await clearUserChatCache(currentUid);
      }
    } catch {
      setError(null);
    } finally {
      setSession(null);
      setStatus('unauthenticated');
    }
  }, [session?.accessToken, session?.user]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      isLoading: status === 'loading',
      isAuthenticated: status === 'authenticated',
      isSigningIn,
      error,
      signInWithGoogle,
      handleOAuthCallbackUrl,
      signOut,
      clearError,
    }),
    [
      status,
      session,
      isSigningIn,
      error,
      signInWithGoogle,
      handleOAuthCallbackUrl,
      signOut,
      clearError,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);

  if (!value) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }

  return value;
}
