import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { untypedSupabase } from '@/integrations/supabase/untyped';

export interface ReviewSyncStatus {
  state: 'current' | 'catching_up' | 'stale' | 'paused';
  auto_paused: boolean;
  last_run_at: string | null;
  last_complete_at: string | null;
  pending_cases: number;
}
/** Whether the case list still matches its sources (99991798304832). */
export function useReviewSyncStatus() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['review-sync-status', user?.id],
    enabled: !!user?.id,
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedSupabase
        .rpc('get_admin_review_sync_status')
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      return data as ReviewSyncStatus;
    },
    retry: 1,
    staleTime: 60_000,
    refetchInterval: 2 * 60_000,
  });
}
