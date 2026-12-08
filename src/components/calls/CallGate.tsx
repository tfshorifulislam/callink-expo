import { useEffect } from 'react';

import { useAuth } from '@/providers/auth-provider';
import { useCallStore } from '@/services/calls/callStore';
import { connectMobileSocket } from '@/services/socket';
import { CallOverlay } from './CallOverlay';
import { GroupCallOverlay } from './GroupCallOverlay';

export function CallGate() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;

  const setUserId = useCallStore((s) => s.setUserId);
  const bindSocketListeners = useCallStore((s) => s.bindSocketListeners);
  const refreshActiveGroupCalls = useCallStore(
    (s) => s.refreshActiveGroupCalls
  );

  useEffect(() => {
    if (!userId) {
      return;
    }

    setUserId(userId);

    let cancelled = false;
    let cleanup = () => {};

    void connectMobileSocket().then((socket) => {
      if (!socket || cancelled) {
        return;
      }
      cleanup = bindSocketListeners();
      void refreshActiveGroupCalls();
    });

    return () => {
      cancelled = true;
      cleanup();
      useCallStore.getState().resetDirect();
      useCallStore.getState().resetGroup();
    };
  }, [bindSocketListeners, refreshActiveGroupCalls, setUserId, userId]);

  return (
    <>
      <CallOverlay />
      <GroupCallOverlay />
    </>
  );
}
