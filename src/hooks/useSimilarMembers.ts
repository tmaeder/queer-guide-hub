import { useQuery } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';

/**
 * "Members with things in common" — wraps the `similar_members` RPC
 * (migration 99991797023988). The viewer is always the signed-in user; the
 * RPC reads auth.uid() and returns nothing without one.
 *
 * Reasons are what the server is willing to NAME. Places, events and trips
 * only ever arrive as counts, and kink-adjacent vibes and high-risk home
 * cities never arrive at all (outing safety) — the client must not try to
 * reconstruct them.
 */

export type SimilarReasonKind =
  | 'vibes'
  | 'languages'
  | 'home_city'
  | 'hobbies'
  | 'causes'
  | 'friends'
  | 'groups'
  | 'events'
  | 'trips'
  | 'places';

export interface SimilarReason {
  kind: SimilarReasonKind;
  items?: string[];
  count?: number;
}

export interface SimilarMember {
  userId: string;
  displayName: string | null;
  username: string | null;
  avatarUrl: string | null;
  score: number;
  reasons: SimilarReason[];
}

interface Row {
  user_id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  score: number;
  reasons: SimilarReason[] | null;
}

export function useSimilarMembers({
  limit = 24,
  enabled = true,
}: { limit?: number; enabled?: boolean } = {}) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['similar-members', user?.id, limit],
    enabled: !!user && enabled,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<SimilarMember[]> => {
      const { data, error } = await untypedRpc<Row[]>('similar_members', { p_limit: limit });
      if (error) throw error;
      return (data ?? []).map((r) => ({
        userId: r.user_id,
        displayName: r.display_name,
        username: r.username,
        avatarUrl: r.avatar_url,
        score: r.score,
        reasons: Array.isArray(r.reasons) ? r.reasons : [],
      }));
    },
  });
}
