import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export interface SocialSummary {
  friends: number;
  /** Friends shared with the viewer; null for anon viewers and the owner's own view. */
  mutual: number | null;
  groups: number;
  posts: number;
}

interface SocialCountsRpc {
  friends?: number | null;
  mutual?: number | null;
}

/**
 * Head-count summary of a user's social graph for the profile Overview.
 *
 * Friends come from the `get_user_social_counts` RPC: the SELECT policy on
 * `user_relationships` only shows rows the viewer is part of, so a client-side
 * count reads 0 or 1 on anyone else's profile. The RPC returns NULL when the
 * viewer may not see the counts (block, profile or social visibility); the
 * friends tile then reads 0 and drops out.
 */
export function useSocialSummary(userId: string | null | undefined) {
  return useQuery({
    queryKey: ['social-summary', userId],
    enabled: !!userId,
    staleTime: 60_000,
    queryFn: async (): Promise<SocialSummary> => {
      const [counts, groups, posts] = await Promise.all([
        supabase.rpc('get_user_social_counts', { p_user_id: userId! }),
        supabase
          .from('group_memberships')
          .select('group_id', { count: 'exact', head: true })
          .eq('user_id', userId!),
        supabase
          .from('community_posts')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId!),
      ]);
      const social = (counts.data ?? null) as SocialCountsRpc | null;
      return {
        friends: social?.friends ?? 0,
        mutual: social?.mutual ?? null,
        groups: groups.count ?? 0,
        posts: posts.count ?? 0,
      };
    },
  });
}
