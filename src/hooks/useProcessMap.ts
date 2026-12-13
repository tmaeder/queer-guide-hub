import { useQuery } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';
import type { ProcessSnapshot } from '@/components/admin/process-map/processMapModel';

/**
 * Live snapshot for /admin/process-map: every automation plus the queue depths
 * between pipeline stages (`admin_process_map`, admin/moderator-gated).
 * Polled every 30 s while the tab is visible.
 */
export function useProcessMap() {
  return useQuery<ProcessSnapshot>({
    queryKey: ['admin-process-map'],
    queryFn: async () => {
      const { data, error } = await untypedRpc<ProcessSnapshot>('admin_process_map');
      if (error) throw error;
      if (!data) throw new Error('admin_process_map returned nothing');
      return data;
    },
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
}
