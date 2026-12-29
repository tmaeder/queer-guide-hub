import { useQuery } from '@tanstack/react-query';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';
import { getTaxonomyDestinations } from '@/config/taxonomyCatalog';
import { COLOR_TOKENS, FONT_SLOTS, GLOBAL_TOKENS } from '@/components/admin/design/tokenCatalog';
import { CLOUDFLARE_DASHBOARD_SECTIONS } from '@/integrations/supabase/cloudflare';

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
      if (data.postfach?.unit === 'contact center tickets') {
        const { count, error: ticketError } = await untypedFrom('contact_center_tickets')
          .select('id', { head: true, count: 'exact' })
          .in('status', ['open', 'pending']);
        if (ticketError || count == null) delete data.postfach;
        else data.postfach = { count, unit: 'active tickets' };
      }
      return data;
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
  return { ...query, data: { ...CONFIGURED_NAVIGATION_COUNTS, ...query.data } };
}
