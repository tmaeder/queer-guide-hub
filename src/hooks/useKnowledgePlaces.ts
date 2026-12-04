import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export interface KnowledgePlace {
  id: string;
  name: string;
  slug: string;
  country_id?: string | null;
  city_id?: string | null;
}
export interface KnowledgePlacesData {
  countries: KnowledgePlace[];
  cities: KnowledgePlace[];
  villages: KnowledgePlace[];
}

// Walk every page: PostgREST caps a response even when no limit is requested.
export async function fetchKnowledgePlaces(): Promise<KnowledgePlacesData> {
  async function read(table: 'countries' | 'cities' | 'queer_villages') {
    const rows: KnowledgePlace[] = [];
    const columns =
      table === 'countries'
        ? 'id,name,slug'
        : table === 'cities'
          ? 'id,name,slug,country_id'
          : 'id,name,slug,country_id,city_id';
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase
        .from(table)
        .select(columns)
        .is('duplicate_of_id', null)
        .order('id')
        .range(offset, offset + 999);
      if (error) throw error;
      const page = (data ?? []) as unknown as KnowledgePlace[];
      rows.push(...page);
      if (page.length < 1000) return rows;
    }
  }
  const [countries, cities, villages] = await Promise.all([
    read('countries'),
    read('cities'),
    read('queer_villages'),
  ]);
  return { countries, cities, villages };
}

export function useKnowledgePlaces() {
  return useQuery({
    queryKey: ['knowledge-places'],
    queryFn: fetchKnowledgePlaces,
    staleTime: 15 * 60 * 1000,
  });
}
