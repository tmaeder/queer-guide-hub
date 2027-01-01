import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { cityCodesFromRow } from '@/lib/cityCodes';

// ── Shared row shapes ──────────────────────────────────────────────────────────

export interface GeoNode {
  id: string;
  place_type: string;
  name: string;
  slug: string | null;
  safety_gated: boolean;
  duplicate_of_id: string | null;
  child_count: number;
  venue_count: number;
  event_count: number;
  hotel_count: number;
  /** City nodes only: ISO codes, merged in by attachCityCodes. */
  country_code?: string | null;
  region_code?: string | null;
}

/**
 * Adds ISO country/region codes to the city rows of a geo list. Since
 * 99991791233840 two cities in one country can share a name, so the admin
 * tree needs the region to tell them apart. get_geo_children is not widened
 * for this — changing a RETURNS TABLE needs DROP + CREATE — one follow-up
 * select by id is cheaper. A failed lookup leaves the rows without codes
 * rather than failing the tree.
 */
export async function attachCityCodes<T extends { id: string; place_type: string }>(
  rows: T[],
): Promise<(T & { country_code?: string | null; region_code?: string | null })[]> {
  const ids = rows.filter((r) => r.place_type === 'city').map((r) => r.id);
  if (ids.length === 0) return rows;
  const { data, error } = await supabase
    .from('cities')
    .select('id, region_code, countries(code)')
    .in('id', ids);
  if (error || !data) return rows;
  const byId = new Map(
    (data as unknown as Record<string, unknown>[]).map((r) => [
      r.id as string,
      cityCodesFromRow(r),
    ]),
  );
  return rows.map((r) => {
    const codes = byId.get(r.id);
    return codes ? { ...r, country_code: codes.countryCode, region_code: codes.regionCode } : r;
  });
}

export interface GeoBreadcrumbEntry {
  type: string;
  id: string;
  name: string;
  slug: string | null;
}

export interface LandmarkListItem {
  id: string;
  name: string;
  slug: string | null;
  description: string | null;
  image_url: string | null;
  geo_landmark_profiles: { landmark_kind: string } | null;
}

export interface PlaceDetailRow {
  id: string;
  name: string;
  slug: string | null;
  description: string | null;
  image_url: string | null;
  latitude: number | null;
  longitude: number | null;
  safety_gated: boolean;
  city_id: string | null;
  image_metadata: unknown;
  geo_landmark_profiles: {
    landmark_kind: string;
    address: string | null;
    website: string | null;
    accessibility_notes: string | null;
    tags: string[] | null;
    closure_status: string | null;
    opened_on: string | null;
    opened_on_precision: string | null;
    closed_on: string | null;
    closed_on_precision: string | null;
    long_description: string | null;
    sources: Array<{ title: string; url: string }> | null;
  } | null;
}

export interface LandmarkNearbyVenue {
  id: string;
  name: string;
  slug: string;
  category: string | null;
  distanceM: number;
}

export interface GeoIntegrityViolation {
  violation: string;
  entity_type: string;
  entity_id: string;
  entity_name: string;
  expected_id: string;
  actual_id: string;
}

export interface LandmarkFormValues {
  name: string;
  landmark_kind: string;
  description: string;
  address: string;
  website: string;
  accessibility_notes: string;
}

/**
 * The profile FK is composite (place_id, place_type), so PostgREST embeds it as
 * an array rather than detecting one-to-one — unwrap to a single object.
 */
function unwrapProfile<T>(row: Record<string, unknown>): T {
  const p = row.geo_landmark_profiles;
  return { ...row, geo_landmark_profiles: Array.isArray(p) ? (p[0] ?? null) : p } as T;
}

// ── Public hooks ───────────────────────────────────────────────────────────────

/** Approved (non-review) landmarks in a city, for the public rail. */
export function useCityLandmarks(cityId: string | undefined) {
  return useQuery({
    queryKey: ['city-landmarks', cityId],
    enabled: !!cityId,
    queryFn: async (): Promise<LandmarkListItem[]> => {
      const { data, error } = await supabase
        .from('geo_places')
        .select(
          'id, name, slug, description, image_url, geo_landmark_profiles!inner(landmark_kind)',
        )
        .eq('place_type', 'landmark')
        .eq('city_id', cityId!)
        .eq('geo_landmark_profiles.needs_review', false)
        .is('duplicate_of_id', null)
        .order('name');
      if (error) throw error;
      return (data ?? []).map((r) => unwrapProfile<LandmarkListItem>(r as Record<string, unknown>));
    },
  });
}

export interface StolpersteinItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
}

/**
 * Every public Stolperstein landmark with its city and country name, for the
 * /stolpersteine list. City rows are geo_places too; countries come from
 * `countries` (no FK to embed, so two small lookups).
 */
export function useStolpersteine() {
  return useQuery({
    queryKey: ['stolpersteine'],
    queryFn: async (): Promise<StolpersteinItem[]> => {
      const { data, error } = await supabase
        .from('geo_places')
        .select(
          'id, name, slug, description, city_id, country_id, geo_landmark_profiles!inner(landmark_kind, address, needs_review)',
        )
        .eq('place_type', 'landmark')
        .eq('geo_landmark_profiles.landmark_kind', 'stolperstein')
        .eq('geo_landmark_profiles.needs_review', false)
        .is('duplicate_of_id', null)
        .order('name')
        .limit(2000);
      if (error) throw error;
      const rows = (data ?? []).map((r) =>
        unwrapProfile<{
          id: string;
          name: string;
          slug: string | null;
          description: string | null;
          city_id: string | null;
          country_id: string | null;
          geo_landmark_profiles: { address: string | null } | null;
        }>(r as Record<string, unknown>),
      );
      const cityIds = [...new Set(rows.map((r) => r.city_id).filter(Boolean))] as string[];
      const countryIds = [...new Set(rows.map((r) => r.country_id).filter(Boolean))] as string[];
      const [cities, countries] = await Promise.all([
        cityIds.length
          ? supabase.from('geo_places').select('id, name').in('id', cityIds)
          : Promise.resolve({ data: [], error: null }),
        countryIds.length
          ? supabase.from('countries').select('id, name').in('id', countryIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      const cityName = new Map(
        ((cities.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]),
      );
      const countryName = new Map(
        ((countries.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]),
      );
      return rows
        .filter((r) => r.slug)
        .map((r) => ({
          id: r.id,
          name: r.name,
          slug: r.slug!,
          description: r.description,
          address: r.geo_landmark_profiles?.address ?? null,
          city: (r.city_id && cityName.get(r.city_id)) || null,
          country: (r.country_id && countryName.get(r.country_id)) || null,
        }));
    },
  });
}

/** Group Stolpersteine by country, then city, both alphabetically. */
export function groupStolpersteine(items: StolpersteinItem[]) {
  const byCountry = new Map<string, Map<string, StolpersteinItem[]>>();
  for (const item of items) {
    const country = item.country ?? '';
    const city = item.city ?? '';
    if (!byCountry.has(country)) byCountry.set(country, new Map());
    const cities = byCountry.get(country)!;
    if (!cities.has(city)) cities.set(city, []);
    cities.get(city)!.push(item);
  }
  return [...byCountry.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([country, cities]) => ({
      country,
      cities: [...cities.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([city, stones]) => ({ city, stones })),
    }));
}

/** One landmark by public slug (RLS hides safety-gated rows from anon). */
export function usePlaceDetail(slug: string | undefined) {
  return useQuery({
    queryKey: ['place-detail', slug],
    enabled: !!slug,
    queryFn: async (): Promise<PlaceDetailRow | null> => {
      const { data, error } = await supabase
        .from('geo_places')
        .select(
          'id, name, slug, description, image_url, image_metadata, latitude, longitude, safety_gated, city_id, geo_landmark_profiles!inner(landmark_kind, address, website, accessibility_notes, tags, closure_status, opened_on, opened_on_precision, closed_on, closed_on_precision, long_description, sources)',
        )
        .eq('place_type', 'landmark')
        .eq('slug', slug!)
        // Unreviewed landmarks are kept out of search and the sitemap; the
        // detail page must not publish them either.
        .eq('geo_landmark_profiles.needs_review', false)
        .is('duplicate_of_id', null)
        .maybeSingle();
      if (error) throw error;
      return data ? unwrapProfile<PlaceDetailRow>(data as Record<string, unknown>) : null;
    },
  });
}

export interface LandmarkPerson {
  id: string;
  name: string;
  slug: string;
}

/** The people a memorial remembers. Only public, non-merged personalities. */
export function useLandmarkPersonalities(placeId: string | undefined) {
  return useQuery({
    queryKey: ['landmark-personalities', placeId],
    enabled: !!placeId,
    queryFn: async (): Promise<LandmarkPerson[]> => {
      const { data, error } = await untypedFrom('landmark_personalities')
        .select('personalities!inner(id, name, slug, visibility, duplicate_of_id)')
        .eq('place_id', placeId!)
        .eq('personalities.visibility', 'public')
        .is('personalities.duplicate_of_id', null);
      if (error) throw error;
      return ((data ?? []) as unknown as Array<{ personalities: LandmarkPerson }>)
        .map((r) => r.personalities)
        .filter((p) => p?.slug)
        .map(({ id, name, slug }) => ({ id, name, slug }));
    },
  });
}

const NEARBY_RADIUS_M = 1500;

function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Venues within walking distance of a landmark, nearest first. A bounding box
 * keeps the read small; venue RLS hides safety-gated rows from anon.
 */
export function useLandmarkNearbyVenues(
  lat: number | null | undefined,
  lng: number | null | undefined,
) {
  const hasPoint = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);
  return useQuery({
    queryKey: ['landmark-nearby-venues', lat, lng],
    enabled: hasPoint,
    queryFn: async (): Promise<LandmarkNearbyVenue[]> => {
      const dLat = NEARBY_RADIUS_M / 111_000;
      const dLng = dLat / Math.max(0.2, Math.cos(((lat as number) * Math.PI) / 180));
      const { data, error } = await supabase
        .from('venues')
        .select('id, name, slug, category, latitude, longitude')
        .gte('latitude', (lat as number) - dLat)
        .lte('latitude', (lat as number) + dLat)
        .gte('longitude', (lng as number) - dLng)
        .lte('longitude', (lng as number) + dLng)
        .is('duplicate_of_id', null)
        .is('closed_at', null)
        .neq('review_status', 'archived')
        .not('slug', 'is', null)
        .limit(200);
      if (error) throw error;
      return rankLandmarkNearby(lat as number, lng as number, data ?? []);
    },
  });
}

/** Pure: keep rows inside the radius, nearest first, at most six. */
export function rankLandmarkNearby(
  lat: number,
  lng: number,
  rows: Array<{
    id: string;
    name: string;
    slug: string | null;
    category: string | null;
    latitude: number | null;
    longitude: number | null;
  }>,
): LandmarkNearbyVenue[] {
  return rows
    .filter((v) => v.slug && v.latitude != null && v.longitude != null)
    .map((v) => ({
      id: v.id,
      name: v.name,
      slug: v.slug as string,
      category: v.category,
      distanceM: distanceM(lat, lng, Number(v.latitude), Number(v.longitude)),
    }))
    .filter((v) => v.distanceM <= NEARBY_RADIUS_M)
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, 6);
}

/** Ancestor chain (root first) for any geo node. */
export function useGeoBreadcrumbs(placeId: string | undefined) {
  return useQuery({
    queryKey: ['geo-breadcrumbs', placeId],
    enabled: !!placeId,
    queryFn: async (): Promise<GeoBreadcrumbEntry[]> => {
      const { data, error } = await supabase.rpc('get_geo_breadcrumbs', { p_id: placeId! });
      if (error) throw error;
      return (data ?? []) as unknown as GeoBreadcrumbEntry[];
    },
  });
}

// ── Admin hooks (/admin/geography) ────────────────────────────────────────────

/** Children of a tree node (roots when null) with geo/entity counts. */
export function useGeoChildren(parentId: string | null) {
  return useQuery({
    queryKey: ['geo-children', parentId],
    queryFn: async (): Promise<GeoNode[]> => {
      const { data, error } = await supabase.rpc('get_geo_children', {
        p_parent_id: parentId ?? undefined,
      });
      if (error) throw error;
      return attachCityCodes((data ?? []) as GeoNode[]);
    },
  });
}

export interface GeoMoveResult {
  moved: string;
  type: string;
  new_parent: string;
  repaired?: Record<string, number>;
}

/** Full landmark profile row (admin edit dialog). */
export function useLandmarkProfile(placeId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['landmark-profile', placeId],
    enabled: enabled && !!placeId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('geo_landmark_profiles')
        .select('*')
        .eq('place_id', placeId!)
        .single();
      if (error) throw error;
      return data;
    },
  });
}

/** Spine name/description for a landmark (admin edit dialog). */
export function useLandmarkSpine(placeId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['landmark-spine', placeId],
    enabled: enabled && !!placeId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('geo_places')
        .select('id, name, description')
        .eq('id', placeId!)
        .single();
      if (error) throw error;
      return data;
    },
  });
}

function slugifyName(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Create (under a parent) or update (existing id) a landmark. */
export function useSaveLandmark(options: {
  landmarkId: string | null;
  parent: { id: string; name: string } | null;
}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (form: LandmarkFormValues) => {
      if (!form.name.trim()) throw new Error('Name is required');
      if (options.landmarkId) {
        const { error: e1 } = await supabase
          .from('geo_places')
          .update({ name: form.name.trim(), description: form.description || null })
          .eq('id', options.landmarkId);
        if (e1) throw e1;
        const { error: e2 } = await supabase
          .from('geo_landmark_profiles')
          .update({
            landmark_kind: form.landmark_kind,
            address: form.address || null,
            website: form.website || null,
            accessibility_notes: form.accessibility_notes || null,
          })
          .eq('place_id', options.landmarkId);
        if (e2) throw e2;
        return options.landmarkId;
      }
      const slug = `${slugifyName(form.name)}-${slugifyName(options.parent!.name)}`;
      const { data: spine, error: e1 } = await supabase
        .from('geo_places')
        .insert({
          place_type: 'landmark',
          parent_id: options.parent!.id,
          name: form.name.trim(),
          slug,
          description: form.description || null,
        })
        .select('id')
        .single();
      if (e1) throw e1;
      const { error: e2 } = await supabase.from('geo_landmark_profiles').insert({
        place_id: spine.id,
        landmark_kind: form.landmark_kind,
        address: form.address || null,
        website: form.website || null,
        accessibility_notes: form.accessibility_notes || null,
        needs_review: false,
      });
      if (e2) throw e2;
      return spine.id;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['geo-children'] });
      queryClient.invalidateQueries({ queryKey: ['landmark-profile'] });
      queryClient.invalidateQueries({ queryKey: ['landmark-spine'] });
    },
  });
}

export function useGeoIntegrityViolations() {
  return useQuery({
    queryKey: ['geo-integrity'],
    queryFn: async (): Promise<GeoIntegrityViolation[]> => {
      const { data, error } = await supabase
        .from('geo_integrity_violations')
        .select('*')
        .limit(200);
      if (error) throw error;
      return (data ?? []) as GeoIntegrityViolation[];
    },
  });
}

export interface CityResolveQueueRow {
  id: string;
  raw_name: string | null;
  birth_place: string | null;
  requester: string | null;
  state: string;
  last_error: string | null;
  attempts: number;
  updated_at: string;
  candidates: Array<{ name?: string; distance_m?: number }> | null;
}

/** City names the resolver could not place: pending or parked rows only. */
export function useCityResolveQueue() {
  return useQuery({
    queryKey: ['city-resolve-queue'],
    queryFn: async (): Promise<CityResolveQueueRow[]> => {
      const { data, error } = await supabase
        .from('city_resolve_queue')
        .select(
          'id, raw_name, birth_place, requester, state, last_error, attempts, updated_at, candidates',
        )
        .in('state', ['pending', 'data_unavailable'])
        .order('updated_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as CityResolveQueueRow[];
    },
  });
}
