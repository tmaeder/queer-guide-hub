import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

const CallPanel = lazy(() => import('@/components/calls/CallPanel'));

interface CallSession {
  /** Opens the floating call panel with a RealtimeKit token from call-join. */
  startCall: (token: string) => void;
  inCall: boolean;
}

const CallSessionContext = createContext<CallSession | null>(null);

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
      {token && (
        <Suspense fallback={null}>
          <CallPanel key={token} token={token} onEnd={end} />
        </Suspense>
      )}
    </CallSessionContext.Provider>
  );
}

export function useCallSession(): CallSession {
  const ctx = useContext(CallSessionContext);
  if (!ctx) throw new Error('useCallSession must be used inside CallSessionProvider');
  return ctx;
}
