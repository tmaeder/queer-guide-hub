import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import { SUPPORTED_LOCALES } from '@/i18n/languages';
import { localizedLocation, parseLocation, type CityNameRow } from '@/lib/localizedLocation';

/** PostgREST string literal for use inside `in.(…)`. */
const quoted = (value: string) => `"${value.replace(/["\\]/g, '\\$&')}"`;

/**
 * Formatter for members' stored locations, in the reader's language. Until the
 * city names arrive (or if that request fails) the city keeps its stored
 * spelling; the country is translated without a request.
 */
export function useLocalizedLocations(locations: (string | null | undefined)[]) {
  const { i18n } = useTranslation();
  const locale = i18n?.resolvedLanguage || i18n?.language || 'en';
  const parsed = locations.map(parseLocation).filter((p) => p !== null);
  const names = [...new Set(parsed.map((p) => p.city))].sort();
  const codes = [...new Set(parsed.map((p) => p.countryCode))].sort();

  const { data = [] } = useQuery({
    queryKey: ['location-city-names', names, codes],
    queryFn: async () => {
      const list = `in.(${names.map(quoted).join(',')})`;
      const columns = ['name', 'name_local', ...SUPPORTED_LOCALES.map((l) => `name_i18n->>${l}`)];
      const { data: rows, error } = await supabase
        .from('cities')
        .select('name, name_local, name_i18n, countries!inner(code)')
        .is('duplicate_of_id', null)
        .in('countries.code', codes)
        .or(columns.map((c) => `${c}.${list}`).join(','));
      if (error) throw error;
      return (rows ?? []) as unknown as CityNameRow[];
    },
    enabled: names.length > 0,
    staleTime: 60 * 60 * 1000,
  });

  return (location: string | null | undefined) => localizedLocation(location, locale, data);
}
