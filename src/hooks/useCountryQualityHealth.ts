import { useQuery } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';

export interface CountryQualityHealth {
  probe_ok: boolean;
  generated_at: string;
  totals: {
    countries: number;
    indexable: number;
    publication_ready: number;
    blocked: number;
  };
  dimensions: Record<string, number | null>;
  issues: Record<string, number>;
  backlogs: {
    editorial_review: number;
    translation_review: number;
    image_review: number;
    category_other: number;
    region_review: number;
    unresolved_geography: number;
  };
  review_readiness?: {
    editorial: CountryReviewQueueReadiness;
    translation: CountryReviewQueueReadiness;
    image: CountryReviewQueueReadiness;
  };
  samples: Array<{
    id: string;
    name: string;
    slug: string;
    blockers: string[];
    warnings: string[];
  }>;
}

export interface CountryReviewQueueReadiness {
  total: number;
  ready: number;
  blocked: number;
  issues: Record<string, number>;
}

export function useCountryQualityHealth() {
  return useQuery<CountryQualityHealth>({
    queryKey: ['country-quality-health'],
    queryFn: async () => {
      const { data, error } = await untypedRpc<CountryQualityHealth>('country_quality_health');
      if (error) throw new Error(error.message);
      if (!data?.probe_ok) throw new Error('Country quality probe did not return a valid result.');
      return data;
    },
    staleTime: 60_000,
  });
}
