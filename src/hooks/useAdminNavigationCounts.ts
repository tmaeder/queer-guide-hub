import { useQuery } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';
import { getTaxonomyDestinations } from '@/config/taxonomyCatalog';
import { COLOR_TOKENS, FONT_SLOTS, GLOBAL_TOKENS } from '@/components/admin/design/tokenCatalog';
import { CLOUDFLARE_DASHBOARD_SECTIONS } from '@/integrations/supabase/cloudflare';
import { STAGES as PROCESS_STAGES } from '@/components/admin/process-map/processMapModel';

export interface AdminNavigationCount {
  count: number;
  unit: string;
  approximate?: boolean;
  asOf?: string;
}
export type AdminNavigationCounts = Record<string, AdminNavigationCount>;

export const CONFIGURED_NAVIGATION_COUNTS: AdminNavigationCounts = {
  taxonomies: { count: getTaxonomyDestinations().length, unit: 'vocabularies' },

  design: {
    count: COLOR_TOKENS.length + FONT_SLOTS.length + GLOBAL_TOKENS.length,
    unit: 'editable design tokens',
  },
  cloudflare: {
    count: CLOUDFLARE_DASHBOARD_SECTIONS.length,
    unit: 'configured Cloudflare services',
  },
  'process-map': { count: PROCESS_STAGES.length, unit: 'process stages' },
};

export function useAdminNavigationCounts() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ['admin-navigation-counts', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data, error } = await untypedRpc<AdminNavigationCounts>(
        'get_admin_navigation_counts',
      );
      if (error) throw error;
      if (!data || typeof data !== 'object' || Array.isArray(data))
        throw new Error('Navigation counts returned no usable data');
      return data;
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
  return { ...query, data: { ...CONFIGURED_NAVIGATION_COUNTS, ...query.data } };
}
