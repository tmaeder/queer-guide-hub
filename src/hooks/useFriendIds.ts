import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useGlobalPresence } from '@/hooks/useConversationPresence';
import { useFriendProfiles, type FriendProfile } from '@/hooks/useFriendProfiles';

/**
 * The user ids of the signed-in user's accepted friends.
 *
 * A friendship is one `user_relationships` row that can point either way, so
 * the other side of each row is the friend. RLS only exposes rows the caller
 * is part of, which is why this hook is for the caller's OWN friends only.
 *
 * Deliberately not `useUserRelationships`: that hook is uncached local state
 * and loads blocks and pending requests too, and this one is mounted in the
 * header on every page.
 */
export function useFriendIds(userId: string | null | undefined) {
  return useQuery({
    queryKey: ['friend-ids', userId],
    enabled: !!userId,
    staleTime: 60_000,
    queryFn: async (): Promise<Set<string>> => {
      const { data, error } = await supabase
        .from('user_relationships')
        .select('user_id, target_user_id')
        .eq('relationship_type', 'friend')
        .eq('status', 'accepted')
        .or(`user_id.eq.${userId},target_user_id.eq.${userId}`);
      if (error) throw error;
      return new Set(
        (data ?? []).map((row) => (row.user_id === userId ? row.target_user_id : row.user_id)),
      );
    },
  });
}

/**
 * The ids of the caller's friends who are online now, sorted, or null while
 * the friend list loads. Presence only carries users who opted into the
 * global online dot (presence_visibility.global_dot), so this lists the
 * friends who chose to be visible, never everyone who is connected.
 */
export function useOnlineFriendIds(userId: string | null | undefined): string[] | null {
  const { data: friendIds } = useFriendIds(userId);
  const onlineUsers = useGlobalPresence();
  if (!friendIds) return null;
  const ids: string[] = [];
  for (const id of friendIds) if (onlineUsers.has(id)) ids.push(id);
  return ids.sort();
}

/** How many of the caller's friends are online now, or null while loading. */
export function useFriendsOnlineCount(userId: string | null | undefined): number | null {
  const ids = useOnlineFriendIds(userId);
  return ids === null ? null : ids.length;
}

/**
 * The caller's online friends with name and avatar, alphabetical, or null
 * while the friend list loads. A friend whose profile has not loaded yet is
 * still listed (with a null name) so the count and the list never disagree.
 */
export function useOnlineFriends(userId: string | null | undefined): FriendProfile[] | null {
  const ids = useOnlineFriendIds(userId);
  const profiles = useFriendProfiles(ids ?? [], ids !== null);
  if (ids === null) return null;
  const byId = new Map(profiles.map((p) => [p.user_id, p]));
  return ids
    .map((id) => byId.get(id) ?? { user_id: id, display_name: '', avatar_url: null })
    .sort((a, b) => (a.display_name || '').localeCompare(b.display_name || ''));
}
