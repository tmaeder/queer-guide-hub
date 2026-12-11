import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { FriendsDisplay, GroupsDisplay } from '@/lib/profileSocialDisplay';

export interface SocialSummary {
  /** null when the viewer may not see it or the member hid it. */
  friends: number | null;
  /** Friends shared with the viewer; null for anon viewers and the owner's own view. */
  mutual: number | null;
  /** null when the viewer may not see it or the member hid it. */
  groups: number | null;
  posts: number;
  /** What the member chose to show; null when the viewer may see nothing. */
  friendsDisplay: FriendsDisplay | null;
  groupsDisplay: GroupsDisplay | null;
}

interface SocialCountsRpc {
  friends?: number | null;
  mutual?: number | null;
  groups?: number | null;
  friends_display?: FriendsDisplay | null;
  groups_display?: GroupsDisplay | null;
}

/**
 * Head-count summary of a user's social graph for the profile.
 *
 * Friends and groups both come from the `get_user_social_counts` RPC, which
 * applies block, profile visibility, social visibility and the member's
 * friends_display / groups_display choice. It returns NULL when the viewer may
 * see nothing, and a NULL count for one the member hid.
 */
export function useSocialSummary(userId: string | null | undefined) {
  return useQuery({
    queryKey: ['social-summary', userId],
    enabled: !!userId,
    staleTime: 60_000,
    queryFn: async (): Promise<SocialSummary> => {
      const [counts, posts] = await Promise.all([
        supabase.rpc('get_user_social_counts', { p_user_id: userId! }),
        supabase
          .from('community_posts')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId!),
      ]);
      const social = (counts.data ?? null) as SocialCountsRpc | null;
      return {
        friends: social?.friends ?? null,
        mutual: social?.mutual ?? null,
        groups: social?.groups ?? null,
        posts: posts.count ?? 0,
        friendsDisplay: social?.friends_display ?? null,
        groupsDisplay: social?.groups_display ?? null,
      };
    },
  });
}
