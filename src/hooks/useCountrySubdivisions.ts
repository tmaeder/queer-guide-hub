import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export interface CountrySubdivision {
  code: string;
  name: string;
}

/**
 * First-level subdivisions (states, provinces, cantons, Länder) of one
 * country, sorted by name. Feeds the "State/Province" select in the CMS
 * editor. Empty when no country is chosen or the country has none on file.
 */
export function useCountrySubdivisions(countryId: string | null | undefined) {
  return useQuery({
    queryKey: ['country-subdivisions', countryId],
    enabled: !!countryId,
    staleTime: 24 * 60 * 60 * 1000,
    queryFn: async (): Promise<CountrySubdivision[]> => {
      const { data, error } = await supabase
        .from('country_subdivisions')
        .select('code, name')
        .eq('country_id', countryId!)
        .order('name');
      if (error) throw error;
      return data ?? [];
    },
  });
}
