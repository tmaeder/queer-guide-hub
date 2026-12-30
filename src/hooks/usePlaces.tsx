import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database, Tables } from '@/integrations/supabase/types';
import { calculateDistanceKm } from '@/utils/calculateDistance';

type Country = Database['public']['Tables']['countries']['Row'];
type City = Database['public']['Tables']['cities']['Row'];

// Extended types with joins (re-exported for consumers that need them)
export type { Country, City };
export type CountryWithRegions = Tables<'countries'> & { regions?: Tables<'regions'> };
export type CityWithCountry = Tables<'cities'> & { countries?: Tables<'countries'> };

/**
 * What `useOptimizedCity` / `useOptimizedCountry` ACTUALLY return.
 *
 * Both queries select an embed, and both hooks used to declare the bare
 * generated Row type — so every `city.countries.…` and `country.continents.…`
 * on the detail pages was a type error. There were 22 of them sitting in
 * `scripts/typecheck-baseline.json` (21 on CityDetail, 1 on CountryDetail),
 * which is what a baselined error looks like when the fix is one line in the
 * hook rather than a change at each call site. Typing the embed here clears
 * the whole group.
 *
 * The embeds are PARTIAL selects, so they are spelled out rather than reusing
 * the full Row: claiming the whole `countries` row on `city.countries` would
 * type-check reads of columns the query never asked for, which is the same
 * class of lie in the other direction.
 */
export type CityWithCountryEmbed = City & {
  countries:
    | (Pick<
        Country,
        'id' | 'name' | 'slug' | 'code' | 'currency' | 'equality_score' | 'flag_emoji'
      > & { lgbti_criminalization: Country['lgbti_criminalization'] })
    | null;
};

export type CountryWithGeoEmbeds = Country & {
  continents: { name: string | null } | null;
  regions: { name: string | null } | null;
};

interface PlacesFilters {
  search?: string;
  continent?: string;
  populationRange?: [number, number];
  limit?: number;
  offset?: number;
  /** Skip the network fetch when false. Used by /map to defer the
   *  cities + countries fetch until those layers are toggled on. */
  enabled?: boolean;
  /** PostgREST select list. Defaults to '*'. Pass the fields a caller renders:
   *  the /map city layer asked for every column of 500 cities (5.6 MB raw per
   *  call) to draw pins that use seven of them. */
  columns?: string;
}

const COUNTRIES_QUERY_KEY = 'countries';
const CITIES_QUERY_KEY = 'cities';
const CACHE_TIME = 30 * 60 * 1000; // 30 minutes - geographic data is stable
const STALE_TIME = 15 * 60 * 1000; // 15 minutes

export function useOptimizedCountries(filters?: PlacesFilters) {
  const fetchCountries = async (): Promise<Country[]> => {
    let query = supabase
      .from('countries')
      .select(filters?.columns ?? '*')
      .is('duplicate_of_id', null)
      .order('name', { ascending: true });

    if (filters?.search) {
      query = query.or(`name.ilike.%${filters.search}%,capital.ilike.%${filters.search}%`);
    }

    if (filters?.populationRange) {
      query = query
        .gte('population', filters.populationRange[0])
        .lte('population', filters.populationRange[1]);
    }

    // Countries table has ~250 rows total (UN + territories). Default to 300 so
    // alphabetical cutoff doesn't drop Spain / Thailand / United Kingdom /
    // United States from the result set.
    query = query.limit(filters?.limit || 300);

    if (filters?.offset) {
      query = query.range(filters.offset, filters.offset + (filters.limit || 300) - 1);
    }

    const { data, error } = await query;

    if (error) throw error;
    // `columns` is a runtime string, so PostgREST typegen cannot infer it; a
    // narrowed select returns the subset of Country the caller asked for.
    return (data || []) as unknown as Country[];
  };

  const {
    data: countries = [],
    isLoading,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: [COUNTRIES_QUERY_KEY, filters],
    queryFn: fetchCountries,
    enabled: filters?.enabled !== false,
    gcTime: CACHE_TIME,
    staleTime: STALE_TIME,
    refetchOnWindowFocus: false,
    retry: 3,
  });

  return {
    countries,
    loading: isLoading,
    error: error?.message || null,
    isFetching,
    refetch,
  };
}

export function useOptimizedCities(filters?: PlacesFilters & { countryId?: string }) {
  const fetchCities = async (): Promise<City[]> => {
    // Exclude placeholder ("tmp-") cities — auto-created ingest stubs that must not
    // surface on the explore map, listings, or search (see find_nearest_city migration).
    // nullsFirst:false is load-bearing — Postgres puts NULLs first on DESC, which
    // floated population-less ingest stubs above Berlin/Munich on country pages.
    //
    // shell_status is the archive gate: 'ghost' is the disposition
    // archive_city_as_nonplace writes, 'merged' rides duplicate_of_id. This is
    // what cities_directory() and sitemap-places.xml.ts already filter on, but
    // this hook — which is what CountryDetail renders — did not, so archived
    // cities kept appearing on country pages.
    let query = supabase
      .from('cities')
      .select(filters?.columns ?? '*')
      .is('duplicate_of_id', null)
      .not('slug', 'like', 'tmp-%')
      .not('shell_status', 'in', '("ghost","merged")')
      .order('population', { ascending: false, nullsFirst: false });

    if (filters?.countryId) {
      query = query.eq('country_id', filters.countryId);
    }

    if (filters?.search) {
      query = query.or(`name.ilike.%${filters.search}%,region_name.ilike.%${filters.search}%`);
    }

    if (filters?.populationRange) {
      query = query
        .gte('population', filters.populationRange[0])
        .lte('population', filters.populationRange[1]);
    }

    if (filters?.limit) {
      query = query.limit(filters.limit);
    }

    if (filters?.offset) {
      query = query.range(filters.offset, filters.offset + (filters.limit || 10000) - 1);
    }

    const { data, error } = await query;

    if (error) throw error;
    return (data || []) as unknown as City[];
  };

  const {
    data: cities = [],
    isLoading,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: [CITIES_QUERY_KEY, filters],
    queryFn: fetchCities,
    enabled: filters?.enabled !== false,
    gcTime: CACHE_TIME,
    staleTime: STALE_TIME,
    refetchOnWindowFocus: false,
    retry: 3,
  });

  return {
    cities,
    loading: isLoading,
    error: error?.message || null,
    isFetching,
    refetch,
  };
}

export function useOptimizedCountry(countrySlug: string) {
  const fetchCountry = async (): Promise<CountryWithGeoEmbeds | null> => {
    // Try slug first, fall back to ID for backwards compatibility
    const { data, error } = await supabase
      .from('countries')
      .select('*, continents(name), regions(name)')
      .eq('slug', countrySlug)
      .maybeSingle();

    if (error) throw error;
    if (data) return data as CountryWithGeoEmbeds;

    const { data: byId, error: idError } = await supabase
      .from('countries')
      .select('*, continents(name), regions(name)')
      .eq('id', countrySlug)
      .maybeSingle();

    if (idError) throw idError;
    return byId as CountryWithGeoEmbeds | null;
  };

  const {
    data: country,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: [COUNTRIES_QUERY_KEY, countrySlug],
    queryFn: fetchCountry,
    gcTime: CACHE_TIME,
    staleTime: STALE_TIME,
    enabled: !!countrySlug,
    refetchOnWindowFocus: false,
  });

  return {
    country,
    loading: isLoading,
    error: error?.message || null,
    refetch,
  };
}

export function useOptimizedCity(citySlug: string) {
  // The countries embed is load-bearing: CityRightsTab + useOptimizedCountry
  // resolve national rights data through city.countries.
  const fetchCity = async (): Promise<CityWithCountryEmbed | null> => {
    // Try slug first, fall back to ID for backwards compatibility
    const { data, error } = await supabase
      .from('cities')
      .select(
        '*, countries(id, name, slug, code, currency, equality_score, flag_emoji, lgbti_criminalization)',
      )
      .eq('slug', citySlug)
      .maybeSingle();

    if (error) throw error;
    if (data) return rejectGhost(await followMerged(data as CityWithCountryEmbed));

    // Fallback: try as ID (UUID or numeric)
    const { data: byId, error: idError } = await supabase
      .from('cities')
      .select(
        '*, countries(id, name, slug, code, currency, equality_score, flag_emoji, lgbti_criminalization)',
      )
      .eq('id', citySlug)
      .maybeSingle();

    if (idError) throw idError;
    return rejectGhost(await followMerged(byId as CityWithCountryEmbed | null));
  };

  // Merged duplicates (duplicate_of_id set) keep their old slug; resolve it to
  // the canonical survivor so old city URLs land on the consolidated record.
  const followMerged = async (
    city: CityWithCountryEmbed | null,
  ): Promise<CityWithCountryEmbed | null> => {
    const canonicalId = city?.duplicate_of_id;
    if (!city || !canonicalId) return city;
    const { data: canonical, error } = await supabase
      .from('cities')
      .select(
        '*, countries(id, name, slug, code, currency, equality_score, flag_emoji, lgbti_criminalization)',
      )
      .eq('id', canonicalId)
      .maybeSingle();
    if (error) throw error;
    return (canonical as CityWithCountryEmbed | null) ?? city;
  };

  /**
   * A `ghost` city is archived — `archive_city_as_nonplace` writes it for a row
   * that is not a place at all (a Bundesland, a country in German, a continent).
   * Its detail page must 404 rather than publish a "LGBTQ+ guide to Hessen".
   *
   * This gates the RESOLVED row, not the query, because a `merged` row still has
   * to be fetchable for `followMerged` to redirect through it. Applying the
   * filter in the select would break every merge redirect. Gating the result
   * also correctly 404s a merged row whose canonical target is itself a ghost.
   */
  const rejectGhost = (city: CityWithCountryEmbed | null): CityWithCountryEmbed | null =>
    city && (city as { shell_status?: string | null }).shell_status === 'ghost' ? null : city;

  const {
    data: city,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: [CITIES_QUERY_KEY, citySlug],
    queryFn: fetchCity,
    gcTime: CACHE_TIME,
    staleTime: STALE_TIME,
    enabled: !!citySlug,
    refetchOnWindowFocus: false,
  });

  return {
    city,
    loading: isLoading,
    error: error?.message || null,
    refetch,
  };
}

// Imperative fetch functions (migrated from usePlaces)

export async function fetchCitiesByCountry(countryId: string): Promise<CityWithCountry[]> {
  const { data, error } = await supabase
    .from('cities')
    .select('*, countries (*)')
    .eq('country_id', countryId)
    .is('duplicate_of_id', null)
    .not('slug', 'like', 'tmp-%')
    .order('population', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function searchLocations(query: string) {
  const [countriesResult, citiesResult] = await Promise.all([
    supabase
      .from('countries')
      .select('*, regions (*)')
      .is('duplicate_of_id', null)
      .ilike('name', `%${query}%`),
    supabase
      .from('cities')
      .select('*, countries (*)')
      .is('duplicate_of_id', null)
      .not('slug', 'like', 'tmp-%')
      .ilike('name', `%${query}%`)
      .limit(20),
  ]);
  return {
    countries: countriesResult.data || [],
    cities: citiesResult.data || [],
  };
}

export async function findNearbyCities(userLocation: {
  latitude: number;
  longitude: number;
}): Promise<Array<CityWithCountry & { distance: number }>> {
  const { data, error } = await supabase
    .from('cities')
    .select('*, countries (*)')
    .is('duplicate_of_id', null)
    .not('slug', 'like', 'tmp-%')
    .not('latitude', 'is', null)
    .not('longitude', 'is', null);
  if (error) throw error;
  return (data || [])
    .map((city) => ({
      ...city,
      distance: calculateDistanceKm(
        userLocation.latitude,
        userLocation.longitude,
        Number(city.latitude),
        Number(city.longitude),
      ),
    }))
    .filter((c: { distance: number }) => c.distance <= 500)
    .sort((a: { distance: number }, b: { distance: number }) => a.distance - b.distance)
    .slice(0, 20);
}
