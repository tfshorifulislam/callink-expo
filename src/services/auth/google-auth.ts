import type { AuthSession } from '@/types/auth';
import { AuthError } from '@/types/auth';

export type GoogleSignInHandler = () => Promise<AuthSession>;

let googleSignInHandler: GoogleSignInHandler | null = null;

export function configureGoogleSignIn(handler: GoogleSignInHandler): void {
  googleSignInHandler = handler;
}

export function isGoogleSignInConfigured(): boolean {
  return googleSignInHandler !== null;
}

export async function signInWithGoogle(): Promise<AuthSession> {
  if (!googleSignInHandler) {
    throw new AuthError(
      'not_configured',
      'Google sign-in is not connected to the Callink backend yet. Please try again later.',
    );
  }

  return googleSignInHandler();
}
