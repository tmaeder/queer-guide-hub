import { createContext, useContext } from 'react';

export interface CallSession {
  /** Opens the floating call panel with a RealtimeKit token from call-join. */
  startCall: (token: string) => void;
  inCall: boolean;
}

export const CallSessionContext = createContext<CallSession | null>(null);

/** The active video call; provided by CallSessionProvider above the routes. */
export function useCallSession(): CallSession {
  const ctx = useContext(CallSessionContext);
  if (!ctx) throw new Error('useCallSession must be used inside CallSessionProvider');
  return ctx;
}
