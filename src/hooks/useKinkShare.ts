import { useQuery } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';
import type { KinkVisibleRow } from '@/lib/kinks/types';

export interface KinkShareViewRow extends KinkVisibleRow {
  owner_display_name: string | null;
  owner_avatar_url: string | null;
}

/** Resolve a share code (viewer must be signed in + intimate-eligible). */
export function useKinkShareView(code: string | undefined) {
  return useQuery({
    queryKey: ['kink-share', 'view', code],
    enabled: !!code,
    retry: false,
    queryFn: async (): Promise<KinkShareViewRow[]> => {
      const { data, error } = await untypedRpc<KinkShareViewRow[]>('kink_share_view', {
        p_code: code,
      });
      if (error) throw error;
      return data ?? [];
    },
  });
}
