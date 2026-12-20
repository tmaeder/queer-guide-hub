import { useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

/** Backstop for missed realtime events: a visible tab checks once a minute. */
export const SHARE_KEYS_INTERVAL_MS = 60_000;

/** Counter that makes each subscription run's channel topic unique. */
let run = 0;

/**
 * Hands message keys to participants' new devices from any page, so "this
 * device gets the key the next time another person in this conversation opens
 * Queer Guide" is true. Mounted once, in LayoutShell.
 *
 * Realtime makes it instant: when another participant's device publishes an
 * epoch (it opened a thread it had no key for), this tab wraps the older epochs
 * for it; when a wrap arrives, locked messages retry at once.
 */
export function useShareMessageKeys() {
  const { user } = useAuth();
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    // The key code is loaded here, for signed-in members only, instead of in
    // the startup code every visitor downloads.
    const session = import('@/lib/e2ee/session');
    // A member with no device yet gets one now, so messages sent to them can
    // be read without the sender coming back online. No-op otherwise.
    void session.then((m) => m.ensureFirstDevice(userId)).catch(() => undefined);
    let cancelled = false;
    let sharing = false;
    let again = false;
    const share = () => {
      // One run at a time; a burst of events collapses into one follow-up run.
      if (sharing) {
        again = true;
        return;
      }
      sharing = true;
      session
        .then((m) => m.shareMissingKeys(userId))
        .catch((e) => console.error('E2EE key share failed:', e))
        .finally(() => {
          sharing = false;
          if (again && !cancelled) {
            again = false;
            share();
          }
        });
    };
    const poll = () => {
      if (document.visibilityState === 'visible') share();
    };
    poll();
    const id = window.setInterval(poll, SHARE_KEYS_INTERVAL_MS);
    document.addEventListener('visibilitychange', poll);

    // RLS limits both tables to this user's conversations. Wraps are not
    // filtered by device: this tab's device may be created after mount (the
    // first time messages open), and key changes are rare.
    const onKeys = (payload: { new: unknown }) =>
      void session
        .then((m) => m.keysChanged((payload.new as { conversation_id: string }).conversation_id))
        .catch(() => undefined);
    const channel = supabase
      .channel(`e2ee-keys:${userId}:${++run}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'e2ee_conversation_epochs' },
        (payload) => {
          onKeys(payload);
          if ((payload.new as { created_by: string }).created_by !== userId) share();
        },
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'e2ee_key_wraps' },
        onKeys,
      )
      .subscribe();

    return () => {
      cancelled = true;
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', poll);
      void supabase.removeChannel(channel);
    };
  }, [userId]);
}
