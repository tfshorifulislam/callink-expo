import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';

import { signInWithGoogle as requestGoogleSignIn } from '@/services/auth/google-auth';
import { clearStoredSession, loadStoredSession, saveStoredSession } from '@/services/auth/session';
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

  useEffect(() => {
    let isMounted = true;

    async function restoreSession() {
      try {
        const storedSession = await loadStoredSession();

        if (!isMounted) {
          return;
        }

        setSession(storedSession);
        setStatus(storedSession ? 'authenticated' : 'unauthenticated');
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

  const signInWithGoogle = useCallback(async () => {
    setError(null);
    setIsSigningIn(true);

    try {
      const nextSession = await requestGoogleSignIn();

      await saveStoredSession(nextSession);

      setSession(nextSession);
      setStatus('authenticated');
    } catch (caught) {
      setError(getAuthErrorMessage(caught));
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    setError(null);

    try {
      await clearStoredSession();
    } catch {
      setError(null);
    } finally {
      setSession(null);
      setStatus('unauthenticated');
    }
  }, []);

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
      signOut,
      clearError,
    }),
    [status, session, isSigningIn, error, signInWithGoogle, signOut, clearError],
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
