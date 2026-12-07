import { useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useProfile } from '@/hooks/useProfile';
import { untypedRpc } from '@/integrations/supabase/untyped';

/** How often a visible tab reports "online". The server counts 2 minutes. */
export const HEARTBEAT_INTERVAL_MS = 60_000;

function beat() {
  // Fire and forget: a missed beat only means the dot appears a minute late.
  void untypedRpc('touch_online_heartbeat');
}

/**
 * Reports the signed-in user as online for the friends-only status, once a
 * minute while a tab is visible, if they opted in
 * (`presence_visibility.to_friends`). Mounted once, in LayoutShell.
 *
 * When the setting is off it still calls the server once, which deletes any
 * leftover heartbeat, so switching off hides the user right away.
 */
export function useOnlineHeartbeat() {
  const { user } = useAuth();
  const { profile } = useProfile();
  const userId = user?.id;
  const visibility = profile?.presence_visibility as { to_friends?: boolean } | null | undefined;
  const optedIn = Boolean(visibility?.to_friends);
  const profileLoaded = !!profile;

  useEffect(() => {
    if (!userId || !profileLoaded) return;
    beat();
    if (!optedIn) return;

    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') beat();
    }, HEARTBEAT_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') beat();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, profileLoaded, optedIn]);
}
