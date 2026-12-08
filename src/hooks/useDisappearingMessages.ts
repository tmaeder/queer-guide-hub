import { useCallback, useEffect, useMemo, useState } from 'react';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { isExpired, msUntilNextExpiry } from '@/lib/messaging/disappearing';

/**
 * Drops messages whose timer has run out and re-renders at the next expiry.
 * The server already hides expired rows; this removes the ones already on screen.
 */
export function useUnexpired<T extends { expires_at?: string | null }>(list: T[]): T[] {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    // Next expiry still on screen (after `now`), timed from the real clock: one
    // that already passed since the last render fires at once.
    const next = msUntilNextExpiry(list, now);
    if (next === null) return;
    const wait = Math.max(0, now + next - Date.now());
    // setTimeout caps at ~24.8 days; re-check then if the next expiry is later.
    const id = setTimeout(() => setNow(Date.now()), Math.min(wait + 50, 2 ** 31 - 1));
    return () => clearTimeout(id);
  }, [list, now]);
  return useMemo(() => list.filter((m) => !isExpired(m, now)), [list, now]);
}

/** Sets a conversation's disappearing-message timer (null = off). */
export function useSetMessageTtl(conversationId: string) {
  const [saving, setSaving] = useState(false);
  const setTtl = useCallback(
    async (seconds: number | null) => {
      setSaving(true);
      try {
        const { error } = await untypedRpc('set_conversation_message_ttl', {
          p_conversation: conversationId,
          p_seconds: seconds,
        });
        if (error) throw error;
      } finally {
        setSaving(false);
      }
    },
    [conversationId],
  );
  return { setTtl, saving };
}
