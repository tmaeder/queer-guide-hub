import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { utcDateRange, type AnalyticsReport } from '@/lib/redirects/analytics';
import { parseFlyerLink, type FlyerCampaign } from '@/lib/redirects/flyer';

/** Every flyer short link, newest first, read back from its campaign tags. */
export function useFlyerCampaigns() {
  return useQuery({
    queryKey: ['flyer-campaigns'],
    queryFn: async (): Promise<FlyerCampaign[]> => {
      const { data, error } = await supabase
        .from('redirects')
        .select(
          'id,slug,target,click_count,created_at,is_enabled,domain_id,domain_hostname,is_domain_root',
        )
        .eq('type', 'SHORT')
        // Flyers are recognised by their campaign tag, not their slug: since
        // 2026-12-12 slugs are short (`zurich-events`) and carry no prefix.
        .ilike('target', '%utm_campaign=flyer-%')
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw new Error(error.message);
      return (data ?? []).flatMap((row) => parseFlyerLink(row) ?? []);
    },
  });
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** QR scans of the given flyer links over the last 30 days, bots excluded. */
export function useFlyerScanReport(linkIds: string[]) {
  return useQuery({
    queryKey: ['flyer-scan-report', linkIds],
    enabled: linkIds.length > 0,
    queryFn: async () => {
      const end = new Date();
      const start = new Date(end.getTime() - 29 * 86_400_000);
      const { data, error } = await untypedRpc<AnalyticsReport>('redirect_analytics_report', {
        p_filters: {
          linkIds,
          qr: true,
          excludeBots: true,
          interval: 'day',
          ...utcDateRange(isoDay(start), isoDay(end)),
        },
      });
      if (error || !data) throw new Error(error?.message ?? 'Could not load scan activity');
      return data;
    },
  });
}
