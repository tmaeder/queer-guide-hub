import { lazy, Suspense, useCallback, useMemo, useState, type ReactNode } from 'react';
import { CallSessionContext } from '@/hooks/useCallSession';
import { IncomingCallBanner } from './IncomingCallBanner';

const CallPanel = lazy(() => import('./CallPanel'));

/**
 * Holds the active video call above the routes, like the audio mini-bar, so a
 * call keeps running while the member moves to the chat, a group or a trip.
 */
export function CallSessionProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const end = useCallback(() => setToken(null), []);
  const value = useMemo(() => ({ startCall: setToken, inCall: token !== null }), [token]);

  return (
    <CallSessionContext.Provider value={value}>
      {children}
      <IncomingCallBanner />
      {token && (
        <Suspense fallback={null}>
          <CallPanel key={token} token={token} onEnd={end} />
        </Suspense>
      )}
    </CallSessionContext.Provider>
  );
}
