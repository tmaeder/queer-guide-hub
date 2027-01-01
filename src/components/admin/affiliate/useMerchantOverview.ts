import { useQuery } from '@tanstack/react-query';
import { untypedSupabase } from '@/integrations/supabase/untyped';
import type { MerchantOverviewRow } from './merchantTypes';

export function useMerchantOverview(days: string) {
  return useQuery({
    queryKey: ['merchant-overview', days],
    retry: false,
    queryFn: async (): Promise<MerchantOverviewRow[]> => {
      const { data, error } = await untypedSupabase
        .rpc('admin_merchant_overview', {
          p_days: Number(days),
        })
        .abortSignal(AbortSignal.timeout(15000));
      if (error) throw error;
      return (data ?? []) as MerchantOverviewRow[];
    },
  });
}
