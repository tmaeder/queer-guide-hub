import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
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
 * Reports the signed-in user as online, once a minute while a tab is visible,
 * if they opted into the friends-only status (`presence_visibility.to_friends`)
 * or the global dot (`global_dot`). The server writes the row for auth.uid()
 * only, so nobody can mark someone else online. Mounted once, in LayoutShell.
 *
 * When the setting is off it still calls the server once, which deletes any
 * leftover heartbeat, so switching off hides the user right away.
 */
export function useOnlineHeartbeat() {
  const { user } = useAuth();
  const { profile } = useProfile();
  const userId = user?.id;
  const visibility = profile?.presence_visibility as
    { to_friends?: boolean; global_dot?: boolean } | null | undefined;
  const optedIn = Boolean(visibility?.to_friends || visibility?.global_dot);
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

/**
 * Which of these users show the global online dot right now: opted in
 * (`global_dot`) and a heartbeat in the last 2 minutes. Signed-in callers only;
 * the server checks the opt-in, so nobody else is ever returned.
 */
export function useOnlineMembers(userIds: (string | null | undefined)[]): Set<string> {
  const { user } = useAuth();
  const ids = useMemo(
    () => [...new Set(userIds.filter((id): id is string => !!id))].sort().slice(0, 500),
    [userIds],
  );
  const { data } = useQuery({
    queryKey: ['online-members', ids],
    enabled: !!user && ids.length > 0,
    staleTime: 30_000,
    refetchInterval: HEARTBEAT_INTERVAL_MS,
    refetchIntervalInBackground: false,
    queryFn: async (): Promise<Set<string>> => {
      const { data: rows, error } = await untypedRpc<{ user_id: string }[]>('get_online_members', {
        p_user_ids: ids,
      });
      if (error) throw new Error(error.message);
      return new Set((rows ?? []).map((r) => r.user_id));
    },
  });
  return data ?? EMPTY;
}

const EMPTY: Set<string> = new Set();
