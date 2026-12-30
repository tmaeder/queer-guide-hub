import { nullableRpc } from '@/integrations/supabase/nullable-rpc';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';

export interface VenueSocialSignal {
  venue_id: string;
  friends_saved: number;
  trip_usage: number;
}

/**
 * Fetch social-proof counts for a batch of venue IDs in one RPC call.
 * Returns a Map<venue_id, VenueSocialSignal> for O(1) lookup when
 * rendering a list.
 *
 * Signed-in only: the RPC is not executable by `anon` (revoked on purpose —
 * `p_viewer_id` is caller-supplied, so an anon grant would expose any
 * user's friend counts). Calling it signed out only produced 401s.
 *
 * Cached for 5 minutes — these change slowly and stale counts are fine.
 */
export function useVenueSocialSignals(venueIds: string[] | undefined) {
  const { user } = useAuth();
  const ids = (venueIds ?? []).filter(Boolean).sort();
  const key = ids.join(',');

  return useQuery({
    queryKey: ['venue-social-signals', key, user?.id ?? 'anon'],
    enabled: !!user && ids.length > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Map<string, VenueSocialSignal>> => {
      const { data, error } = await nullableRpc('get_venue_social_signals', {
        p_venue_ids: ids,
        p_viewer_id: user?.id ?? null,
      });
      if (error) throw error;
      const out = new Map<string, VenueSocialSignal>();
      for (const row of (data ?? []) as VenueSocialSignal[]) {
        out.set(row.venue_id, row);
      }
      return out;
    },
  });
}
