import { useQuery } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';

export interface MilestoneTierSummary {
  total: number;
  ready: number;
}

export interface MilestoneQualitySummary {
  totals: { live: number; published: number; needs_attention: number; other: number };
  tiers: Record<'A' | 'B' | 'C', MilestoneTierSummary>;
  backlog: {
    coverage_open: number;
    category_open: number;
    links_pending: number;
    duplicates_pending: number;
    duplicates_confirmed: number;
    oldest: string | null;
  };
  acceptance: { category: number; links: number };
  coverage: { tier_a_media: number; tier_b_imagery: number };
  averages: { completeness: number; trust: number };
}

export function useMilestoneQualitySummary() {
  return useQuery({
    queryKey: ['milestone-quality-dashboard'],
    queryFn: async () => {
      const { data, error } = await untypedRpc<MilestoneQualitySummary>(
        'milestone_quality_dashboard',
      );
      if (error) throw error;
      return data;
    },
  });
}
