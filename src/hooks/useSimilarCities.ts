import { supabase } from '@/integrations/supabase/client';
import type { PersonalizedCityRow } from '@/hooks/usePersonalizedCities';

export type SimilarCityRow = PersonalizedCityRow & { country_id?: string };

export async function fetchSimilarCitiesPool(
  cityId: string,
  limit: number,
): Promise<SimilarCityRow[]> {
  const { data } = await supabase
    .from('cities')
    .select('id, name, slug, population, country_id, countries:country_id(name, equality_score)')
    .is('duplicate_of_id', null)
    .eq('seo_indexable', true)
    .not('shell_status', 'in', '(ghost,merged)')
    .not('slug', 'is', null)
    .not('slug', 'like', 'tmp-%')
    .neq('id', cityId)
    .gte('population', 100000)
    .order('population', { ascending: false })
    .limit(limit);
  return (data ?? []) as unknown as SimilarCityRow[];
}

export async function fetchSameCountryCities(
  countryId: string,
  cityId: string,
): Promise<SimilarCityRow[]> {
  const { data } = await supabase
    .from('cities')
    .select('id, name, slug, population, country_id, countries:country_id(name, equality_score)')
    .is('duplicate_of_id', null)
    .eq('seo_indexable', true)
    .not('shell_status', 'in', '(ghost,merged)')
    .not('slug', 'is', null)
    .not('slug', 'like', 'tmp-%')
    .eq('country_id', countryId)
    .neq('id', cityId)
    .gte('population', 50000)
    .order('population', { ascending: false })
    .limit(3);
  return (data ?? []) as unknown as SimilarCityRow[];
}
