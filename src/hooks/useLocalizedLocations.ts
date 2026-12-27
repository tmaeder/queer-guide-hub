import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import { SUPPORTED_LOCALES } from '@/i18n/languages';
import { localizedLocation, parseLocation, type CityNameRow } from '@/lib/localizedLocation';

/** PostgREST string literal for use inside `in.(…)`. */
const quoted = (value: string) => `"${value.replace(/["\\]/g, '\\$&')}"`;

/** Names per request: every name is repeated per column, and URLs have a limit. */
const NAMES_PER_REQUEST = 15;

async function fetchCityNames(names: string[], codes: string[]): Promise<CityNameRow[]> {
  const list = `in.(${names.map(quoted).join(',')})`;
  const columns = ['name', 'name_local', ...SUPPORTED_LOCALES.map((l) => `name_i18n->>${l}`)];
  const { data, error } = await supabase
    .from('cities')
    .select('name, name_local, name_i18n, countries!inner(code)')
    .is('duplicate_of_id', null)
    .in('countries.code', codes)
    .or(columns.map((c) => `${c}.${list}`).join(','));
  if (error) throw error;
  return (data ?? []) as unknown as CityNameRow[];
}

/**
 * Formatter for members' stored locations: "city, country" in the reader's
 * language. Until the city names arrive (or if that request fails) it shows
 * the stored city where that is certain, else only the country.
 */
export function useLocalizedLocations(locations: (string | null | undefined)[]) {
  const { i18n } = useTranslation();
  const locale = i18n?.resolvedLanguage || i18n?.language || 'en';
  const parsed = locations.map(parseLocation).filter((p) => p !== null);
  const names = [...new Set(parsed.flatMap((p) => p.candidates))].sort();
  const codes = [...new Set(parsed.map((p) => p.countryCode))].sort();

  const { data = [] } = useQuery({
    queryKey: ['location-city-names', names, codes],
    queryFn: async () => {
      const chunks: string[][] = [];
      for (let i = 0; i < names.length; i += NAMES_PER_REQUEST) {
        chunks.push(names.slice(i, i + NAMES_PER_REQUEST));
      }
      return (await Promise.all(chunks.map((c) => fetchCityNames(c, codes)))).flat();
    },
    enabled: names.length > 0,
    staleTime: 60 * 60 * 1000,
  });

  return (location: string | null | undefined) => localizedLocation(location, locale, data);
}
