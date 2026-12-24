import { useCallback, useEffect, useState } from 'react';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { subscribeTopic } from '@/lib/topicBroadcast';

export interface IncomingCall {
  id: string;
  conversation_id: string;
  caller_name: string;
  expires_at: string;
}

/**
 * The 1:1 call ringing for this user right now. call-join inserts a
 * call_rings row; it arrives on the user's private broadcast topic. A ring
 * clears itself when it expires (45 s).
 */
export function useIncomingCall(userId: string | undefined) {
  const [ring, setRing] = useState<IncomingCall | null>(null);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    // A ring may have started before this page loaded.
    void untypedFrom('call_rings')
      .select('id, conversation_id, caller_name, expires_at')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        const row = (data as IncomingCall[] | null)?.[0];
        if (alive && row) setRing(row);
      });
    const unsubscribe = subscribeTopic(`user:${userId}`, 'call_rings', (payload) => {
      const row = payload.new as IncomingCall | null;
      if (row) setRing(row);
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [userId]);

  useEffect(() => {
    if (!ring) return;
    const ms = Date.parse(ring.expires_at) - Date.now();
    const timer = setTimeout(() => setRing(null), Math.max(0, ms));
    return () => clearTimeout(timer);
  }, [ring]);

  /** Hide the banner; `decline` also deletes the ring row. */
  const dismiss = useCallback(
    async (decline: boolean) => {
      const current = ring;
      setRing(null);
      if (decline && current) await untypedFrom('call_rings').delete().eq('id', current.id);
    },
    [ring],
  );

  return { ring, dismiss };
}
