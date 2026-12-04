import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export interface KnowledgePlace {
  id: string;
  name: string;
  slug: string;
  country_id?: string | null;
  region_name?: string | null;
  continents?: { code: string; name: string } | null;
  image_url?: string | null;
  curated_image_url?: string | null;
  image_flagged?: boolean | null;
  image_metadata?: unknown;
  city_id?: string | null;
}
export interface KnowledgePlacesData {
  countries: KnowledgePlace[];
  cities: KnowledgePlace[];
  villages: KnowledgePlace[];
}

interface CityGroup {
  place: KnowledgePlace;
  villages: KnowledgePlace[];
}
export interface CountryGroup {
  place: KnowledgePlace;
  cities: CityGroup[];
  villages: KnowledgePlace[];
}
export const normalizePlaceName = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase();

export function groupKnowledgePlaces(data: KnowledgePlacesData, query: string, locale: string) {
  const compare = (a: KnowledgePlace, b: KnowledgePlace) => a.name.localeCompare(b.name, locale);
  const countries = new Map<string, CountryGroup>(
    data.countries.map((place) => [place.id, { place, cities: [], villages: [] }]),
  );
  const cities = new Map<string, CityGroup>();
  const unknown: CountryGroup = {
    place: { id: 'unassigned', name: '', slug: '' },
    cities: [],
    villages: [],
  };
  for (const place of data.cities) {
    const city = { place, villages: [] };
    cities.set(place.id, city);
    (countries.get(place.country_id ?? '') ?? unknown).cities.push(city);
  }
  for (const village of data.villages) {
    const city = cities.get(village.city_id ?? '');
    if (city) city.villages.push(village);
    else (countries.get(village.country_id ?? '') ?? unknown).villages.push(village);
  }
  const needle = normalizePlaceName(query.trim());
  const matches = (place: KnowledgePlace) => normalizePlaceName(place.name).includes(needle);
  const groups = [...countries.values()].sort((a, b) => compare(a.place, b.place));
  if (unknown.cities.length || unknown.villages.length) groups.push(unknown);
  return groups
    .map((country) => {
      const countryMatches =
        !needle || (country.place.id !== 'unassigned' && matches(country.place));
      return {
        ...country,
        cities: country.cities
          .map((city) => ({
            ...city,
            villages: city.villages
              .filter((v) => countryMatches || matches(city.place) || matches(v))
              .sort(compare),
          }))
          .filter((city) => countryMatches || matches(city.place) || city.villages.length > 0)
          .sort((a, b) => compare(a.place, b.place)),
        villages: country.villages.filter((v) => countryMatches || matches(v)).sort(compare),
        matches: countryMatches,
      };
    })
    .filter((country) => country.matches || country.cities.length || country.villages.length);
}

const PAGE_SIZE = 1000;
const CITY_PAGE_CONCURRENCY = 4;

async function readPlaces(table: 'countries' | 'cities' | 'queer_villages') {
  const columns =
    table === 'countries'
      ? 'id,name,slug,image_url,curated_image_url,image_flagged,image_metadata,continents(code,name)'
      : table === 'cities'
        ? 'id,name,slug,country_id,region_name'
        : 'id,name,slug,country_id,city_id';
  async function page(offset: number) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .is('duplicate_of_id', null)
      .order('id')
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    return (data ?? []) as unknown as KnowledgePlace[];
  }
  const first = await page(0);
  if (first.length < PAGE_SIZE) return first;
  const rows = [...first];
  const concurrency = table === 'cities' ? CITY_PAGE_CONCURRENCY : 1;
  // Fetch bounded batches in parallel, then consume in stable page order.
  for (let offset = PAGE_SIZE; ; offset += PAGE_SIZE * concurrency) {
    const pages = await Promise.all(
      Array.from({ length: concurrency }, (_, index) => page(offset + index * PAGE_SIZE)),
    );
    for (const result of pages) {
      rows.push(...result);
      if (result.length < PAGE_SIZE) return rows;
    }
  }
}

export function fetchKnowledgeCountries() {
  return readPlaces('countries');
}

export async function fetchKnowledgePlaces(
  countries = fetchKnowledgeCountries(),
): Promise<KnowledgePlacesData> {
  const [countryRows, cities, villages] = await Promise.all([
    countries,
    readPlaces('cities'),
    readPlaces('queer_villages'),
  ]);
  return { countries: countryRows, cities, villages };
}

const countryQuery = {
  queryKey: ['knowledge-place-countries'],
  queryFn: fetchKnowledgeCountries,
  staleTime: 15 * 60 * 1000,
};

export function useKnowledgeCountries() {
  return useQuery(countryQuery);
}

export function useKnowledgePlaces() {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ['knowledge-places'],
    queryFn: () => fetchKnowledgePlaces(queryClient.fetchQuery(countryQuery)),
    staleTime: 15 * 60 * 1000,
  });
}
