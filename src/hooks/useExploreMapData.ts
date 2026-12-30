import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useVenuesQuery } from '@/hooks/useVenues';
import { useEventsQuery } from '@/hooks/useEvents';
import { useOptimizedCities, useOptimizedCountries } from '@/hooks/usePlaces';
import { ink, trackColor } from '@/lib/mapTokens';
import { ROUTE_BULLET_MAP, type Track } from '@/components/transit/routeBulletMap';
// Value imports; both modules import only TYPES back from here, so there is no
// runtime cycle. (`mapDomain` re-exports `MapViewport` with `export type`,
// which erases — if that ever becomes a value re-export this edge is a cycle.)
import { AREA_LAYERS as AREA_LAYER_TYPES } from '@/config/mapLayers';
import { ENTITY_BULLET } from '@/components/map/mapDomain';

// ── Types ──────────────────────────────────────────────────────────────────────

export type LayerType =
  | 'venues'
  | 'events'
  | 'cities'
  | 'countries'
  | 'restrooms'
  | 'hotels'
  | 'neighbourhoods'
  | 'cruising'
  | 'organizations';

export interface MapMarker {
  id: string;
  type: LayerType;
  lat: number;
  lng: number;
  name: string;
  subtitle?: string;
  color: string;
  scale?: number;
  linkTo?: string;
  meta?: Record<string, unknown>;
}

export interface MapViewport {
  center: [number, number]; // [lng, lat]
  zoom: number;
}

export interface ExploreMapFilters {
  search?: string;
  category?: string;
  tags?: string[];
  dateRange?: { start: string; end: string };
  accessible?: boolean;
  /** Geo radius filter: keep only points within radiusKm of (lat, lng). */
  nearMe?: { lat: number; lng: number; radiusKm: number };
  /** Keep only open-now venues / happening-now events (the `live` flag). */
  openNow?: boolean;
  /** Approved cultural assignments. Personal/profile assignments are never map inputs. */
  culturalNodeIds?: string[];
}

// ── Layer colours ──────────────────────────────────────────────────────────────

/**
 * Layer → subway track. This is a projection of `ROUTE_BULLET_MAP`, not a
 * second palette: an entity carries the same colour on the map that its route
 * bullet carries in a list, a card or a search result.
 *
 * The four POINT layers take the four tracks, one each, so no two pin types
 * share a hue. The three AREA layers are deliberately NOT tracks — they render
 * as translucent discs and boundary lines under the pins, and geography is not
 * a line on this map. They take ink, which also keeps them from competing with
 * the pins for attention.
 *
 * Until 2026-08-10 this was Tailwind's stock palette (`#6366f1` indigo,
 * `#ec4899`, `#3b82f6`, `#dc2626`, `#10b981`, `#f59e0b`) — six chromatic hues
 * unrelated to the design system, one of which was the destructive red sitting
 * on a layer that carries no danger meaning.
 */
/** Layer → the `ROUTE_BULLET_MAP` key describing the same entity type lives in
 *  `@/components/map/mapDomain` as `ENTITY_BULLET` — the ONE copy. It was
 *  declared here and then again, verbatim, in `chrome/railDeparture` and
 *  `chrome/LineKey`. */
const LAYER_TRACKS: Record<LayerType, Track | 'ink'> = Object.fromEntries(
  (Object.keys(ENTITY_BULLET) as LayerType[]).map((layer) => [
    layer,
    AREA_LAYER_TYPES.includes(layer)
      ? 'ink'
      : (ROUTE_BULLET_MAP[ENTITY_BULLET[layer]]?.track ?? 'pink'),
  ]),
) as Record<LayerType, Track | 'ink'>;

/**
 * Resolved layer colours, keyed exactly like the old constant.
 *
 * Reads through to the live CSS custom properties on every access instead of
 * freezing hexes at module scope, for two reasons: `/admin/design` can
 * repaint any track at runtime, and module-eval would run before the
 * stylesheet exists (returning empty strings that MapLibre rejects as invalid
 * paint values). Every read here happens inside an effect, long after paint.
 */
export const LAYER_COLORS: Record<LayerType, string> = new Proxy({} as Record<LayerType, string>, {
  get: (_t, key: string) => {
    const track = LAYER_TRACKS[key as LayerType];
    if (!track) return undefined;
    return track === 'ink' ? ink() : trackColor(track);
  },
  has: (_t, key: string) => key in LAYER_TRACKS,
  ownKeys: () => Object.keys(LAYER_TRACKS),
  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
});

/** Density ramp alpha stops `[density, inkAlpha][]`. */
const HEAT_ALPHAS: [number, number][] = [
  [0, 0],
  [0.2, 0.1],
  [0.4, 0.2],
  [0.6, 0.32],
  [0.8, 0.44],
  [1, 0.55],
];

/** Monochrome ink density ramp `[density, color][]` — the single source of
 *  truth for BOTH the canvas heatmap expression and the legend's gradient
 *  swatch, so the two can never drift apart. A function, not a constant: it
 *  resolves `--foreground` live, and a module-scope read would run before the
 *  stylesheet exists. (Was a literal `rgba(0,0,0,…)` ramp, which assumed the
 *  ink is pure black — it is `0 0% 6.7%`.) */
export const monoHeatStops = (): [number, string][] => HEAT_ALPHAS.map(([d, a]) => [d, ink(a)]);

// ── Hook ───────────────────────────────────────────────────────────────────────

interface UseExploreMapDataOptions {
  enabledLayers: LayerType[];
  viewport: MapViewport;
  filters?: ExploreMapFilters;
}

export function useExploreMapData({ enabledLayers, viewport, filters }: UseExploreMapDataOptions) {
  const culturalNodeKey = filters?.culturalNodeIds?.slice().sort().join(',') ?? '';
  const { data: culturalAssignments = [], isFetching: culturalFetching } = useQuery({
    queryKey: ['cultural-map-assignments', culturalNodeKey],
    enabled: culturalNodeKey.length > 0,
    queryFn: async () => {
      const response = await fetch('/api/culture/map-assignments', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nodeIds: culturalNodeKey.split(',') }),
      });
      if (!response.ok) throw new Error(`Cultural map filter unavailable (${response.status})`);
      const payload = (await response.json()) as {
        assignments?: Array<{ node_id: string; entity_type: string; entity_id: string }>;
      };
      return payload.assignments ?? [];
    },
    staleTime: 5 * 60_000,
  });
  // ── Calculate viewport bounds for geographic filtering ────────────────────
  // At zoom level 5+, restrict queries to visible map bounds
  // Below zoom 5, fetch globally to show broader context
  const shouldUseBounds = viewport.zoom >= 5;
  const centerLng = viewport.center[0];
  const centerLat = viewport.center[1];
  const viewportBounds = useMemo(() => {
    if (!shouldUseBounds) return undefined;

    // Calculate bounds from viewport center and zoom
    // Simplified: at zoom level 5, roughly ±40 degrees; adjust accordingly
    const zoomFactor = Math.pow(2, 5 - Math.max(viewport.zoom, 1));
    const latDelta = 80 / zoomFactor;
    const lngDelta = 180 / zoomFactor;

    return {
      minLat: Math.max(-90, centerLat - latDelta),
      maxLat: Math.min(90, centerLat + latDelta),
      minLng: centerLng - lngDelta,
      maxLng: centerLng + lngDelta,
    };
  }, [shouldUseBounds, centerLng, centerLat, viewport.zoom]);

  // ── Venues ─────────────────────────────────────────────────────────────────
  const venuesEnabled = enabledLayers.includes('venues');
  const tagsKey = filters?.tags?.length ? filters.tags.join(',') : '';
  // keepPrevious: markers stay put while a pan's query runs.
  const { venues: rawVenues, isFetching: venuesFetching } = useVenuesQuery(
    venuesEnabled
      ? {
          limit: shouldUseBounds ? 200 : 500, // Reduce limit when using bounds
          ...(filters?.search ? { search: filters.search } : {}),
          ...(filters?.category ? { category: filters.category } : {}),
          ...(tagsKey ? { tags: tagsKey.split(',') } : {}),
          ...(viewportBounds ? { bounds: viewportBounds } : {}),
        }
      : null,
    { keepPrevious: true },
  );

  const venueMarkers = useMemo<MapMarker[]>(() => {
    if (!venuesEnabled) return [];
    return rawVenues
      .filter((v) => typeof v?.latitude === 'number' && typeof v?.longitude === 'number')
      .map((v) => ({
        id: `venue-${v.id}`,
        type: 'venues' as const,
        lat: Number(v.latitude),
        lng: Number(v.longitude),
        name: v.name ?? 'Venue',
        subtitle: v.category ?? undefined,
        color: LAYER_COLORS.venues,
        linkTo: `/venues/${v.slug}`,
        meta: { city: v.city, country: v.country, category: v.category, featured: v.is_featured },
      }));
  }, [rawVenues, venuesEnabled]);

  // ── Events ─────────────────────────────────────────────────────────────────
  const eventsEnabled = enabledLayers.includes('events');
  const dateRangeStart = filters?.dateRange?.start;
  const dateRangeEnd = filters?.dateRange?.end;
  // keepPrevious: markers stay put while a pan's query runs, as they did when
  // this was an imperative fetch whose old result held until the new one landed.
  const { events: rawEvents, isFetching: eventsFetching } = useEventsQuery(
    eventsEnabled
      ? {
          limit: shouldUseBounds ? 150 : 300,
          ...(filters?.search ? { search: filters.search } : {}),
          ...(dateRangeStart && dateRangeEnd
            ? { dateRange: { start: dateRangeStart, end: dateRangeEnd } }
            : {}),
          ...(viewportBounds ? { bounds: viewportBounds } : {}),
        }
      : null,
    { keepPrevious: true },
  );

  const eventMarkers = useMemo<MapMarker[]>(() => {
    if (!eventsEnabled) return [];
    return rawEvents
      .map((e) => {
        // Try event's own coords, then venue's coords, then city coords
        let lat: number | null = null;
        let lng: number | null = null;

        if (typeof e.latitude === 'number' && typeof e.longitude === 'number') {
          lat = e.latitude;
          lng = e.longitude;
        } else if (e.venues && typeof e.venues.latitude === 'number') {
          lat = e.venues.latitude;
          lng = e.venues.longitude;
        }

        if (lat === null || lng === null) return null;

        const startDate = e.start_date ? new Date(e.start_date).toLocaleDateString() : '';

        return {
          id: `event-${e.id}`,
          type: 'events' as const,
          lat,
          lng,
          name: e.title ?? 'Event',
          subtitle: startDate,
          color: LAYER_COLORS.events,
          linkTo: `/events/${e.slug}`,
          meta: {
            startDate: e.start_date,
            endDate: e.end_date,
            eventType: e.event_type,
            venueName: e.venues?.name,
            city: e.city ?? e.venues?.city,
          },
        };
      })
      .filter(Boolean) as MapMarker[];
  }, [rawEvents, eventsEnabled]);

  // ── Cities ─────────────────────────────────────────────────────────────────
  const citiesEnabled = enabledLayers.includes('cities');
  const { cities: rawCities = [], isFetching: citiesFetching } = useOptimizedCities({
    enabled: citiesEnabled,
    limit: 500,
    columns: 'id,name,slug,latitude,longitude,population,is_capital',
    ...(filters?.search ? { search: filters.search } : {}),
  });

  const cityMarkers = useMemo<MapMarker[]>(() => {
    if (!citiesEnabled) return [];
    return rawCities
      .filter((c) => typeof c?.latitude === 'number' && typeof c?.longitude === 'number')
      .map((c) => ({
        id: `city-${c.id}`,
        type: 'cities' as const,
        lat: Number(c.latitude),
        lng: Number(c.longitude),
        name: c.name ?? 'City',
        color: LAYER_COLORS.cities,
        scale: 0.85,
        linkTo: `/city/${c.slug}`,
        meta: {
          population: c.population,
          isCapital: c.is_capital,
        },
      }));
  }, [rawCities, citiesEnabled]);

  // ── Countries ──────────────────────────────────────────────────────────────
  const countriesEnabled = enabledLayers.includes('countries');
  const { countries: rawCountries = [], isFetching: countriesFetching } = useOptimizedCountries({
    enabled: countriesEnabled,
    limit: 250,
    columns: 'id,name,slug,code,capital,latitude,longitude,population',
    ...(filters?.search ? { search: filters.search } : {}),
  });

  const countryMarkers = useMemo<MapMarker[]>(() => {
    if (!countriesEnabled) return [];
    return rawCountries
      .filter((c) => typeof c?.latitude === 'number' && typeof c?.longitude === 'number')
      .map((c) => ({
        id: `country-${c.id}`,
        type: 'countries' as const,
        lat: Number(c.latitude),
        lng: Number(c.longitude),
        name: c.name ?? 'Country',
        subtitle: c.capital ?? undefined,
        color: LAYER_COLORS.countries,
        scale: 0.75,
        linkTo: `/country/${c.slug}`,
        meta: {
          capital: c.capital,
          code: c.code,
          population: c.population,
        },
      }));
  }, [rawCountries, countriesEnabled]);

  // ── Restrooms (Refuge API, viewport-based) ─────────────────────────────────
  const restroomsEnabled = enabledLayers.includes('restrooms');
  const [lat, lng] = [viewport.center[1], viewport.center[0]]; // center is [lng, lat]

  const { data: rawRestrooms = [], isFetching: restroomsFetching } = useQuery({
    queryKey: ['restrooms_map', Math.round(lat * 10) / 10, Math.round(lng * 10) / 10],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('get-refuge-restrooms', {
        body: { lat, lng, per_page: 100 },
      });
      if (error) throw error;
      return (data ?? []) as Array<{
        id: number;
        name: string;
        street: string;
        city: string;
        state: string;
        latitude: number;
        longitude: number;
        accessible: boolean;
        unisex: boolean;
      }>;
    },
    enabled: restroomsEnabled && !(lat === 0 && lng === 0),
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });

  const restroomMarkers = useMemo<MapMarker[]>(() => {
    if (!restroomsEnabled) return [];
    return rawRestrooms
      .filter((r) => typeof r.latitude === 'number' && typeof r.longitude === 'number')
      .map((r) => ({
        id: `restroom-${r.id}`,
        type: 'restrooms' as const,
        lat: r.latitude,
        lng: r.longitude,
        name: r.name || `Restroom at ${r.street || 'Unknown'}`,
        subtitle: [r.city, r.state].filter(Boolean).join(', ') || undefined,
        color: LAYER_COLORS.restrooms,
        meta: { accessible: r.accessible, unisex: r.unisex },
      }));
  }, [rawRestrooms, restroomsEnabled]);

  // ── Hotels (stub) ─────────────────────────────────────────────────────────
  const hotelMarkers = useMemo<MapMarker[]>(() => [], []);

  // ── Neighbourhoods / Queer Villages ──────────────────────────────────────
  const neighbourhoodsEnabled = enabledLayers.includes('neighbourhoods');
  const { data: rawVillages = [], isFetching: villagesFetching } = useQuery({
    queryKey: ['queer_villages_map', filters?.search],
    queryFn: async () => {
      let query = supabase
        .from('queer_villages')
        .select('id, name, slug, latitude, longitude, description, featured, cities:city_id(name)')
        .not('latitude', 'is', null)
        .not('longitude', 'is', null)
        .order('featured', { ascending: false })
        .order('name', { ascending: true })
        .limit(500);
      if (filters?.search) {
        query = query.ilike('name', `%${filters.search}%`);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data ?? [];
    },
    enabled: neighbourhoodsEnabled,
    staleTime: 15 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });

  const neighbourhoodMarkers = useMemo<MapMarker[]>(() => {
    if (!neighbourhoodsEnabled) return [];
    return rawVillages
      .filter((v) => typeof v?.latitude === 'number' && typeof v?.longitude === 'number')
      .map((v) => ({
        id: `neighbourhood-${v.id}`,
        type: 'neighbourhoods' as const,
        lat: Number(v.latitude),
        lng: Number(v.longitude),
        name: v.name ?? 'Neighbourhood',
        subtitle: v.cities?.name ?? undefined,
        color: LAYER_COLORS.neighbourhoods,
        scale: 0.85,
        linkTo: `/villages/${v.slug}`,
        meta: { city: v.cities?.name, featured: v.featured, description: v.description },
      }));
  }, [rawVillages, neighbourhoodsEnabled]);

  // ── Merged output ─────────────────────────────────────────────────────────
  const allMarkers = useMemo<MapMarker[]>(() => {
    const markers = [
      ...venueMarkers,
      ...eventMarkers,
      ...cityMarkers,
      ...countryMarkers,
      ...restroomMarkers,
      ...hotelMarkers,
      ...neighbourhoodMarkers,
    ];
    if (!culturalNodeKey) return markers;
    const allowed = new Set(
      culturalAssignments.map((row) => `${row.entity_type}-${row.entity_id}`),
    );
    return markers.filter((marker) => {
      const entityType =
        marker.type === 'venues'
          ? 'venue'
          : marker.type === 'events'
            ? 'event'
            : marker.type === 'cities'
              ? 'city'
              : marker.type === 'countries'
                ? 'country'
                : null;
      if (!entityType) return false;
      return allowed.has(`${entityType}-${marker.id.replace(/^[^-]+-/, '')}`);
    });
  }, [
    venueMarkers,
    eventMarkers,
    cityMarkers,
    countryMarkers,
    restroomMarkers,
    hotelMarkers,
    neighbourhoodMarkers,
    culturalNodeKey,
    culturalAssignments,
  ]);

  const isFetching =
    venuesFetching ||
    eventsFetching ||
    citiesFetching ||
    countriesFetching ||
    restroomsFetching ||
    villagesFetching;

  const layerCounts: Record<LayerType, number> = {
    venues: venueMarkers.length,
    events: eventMarkers.length,
    cities: cityMarkers.length,
    countries: countryMarkers.length,
    restrooms: restroomMarkers.length,
    hotels: hotelMarkers.length,
    neighbourhoods: neighbourhoodMarkers.length,
    cruising: 0,
    organizations: 0,
  };

  return { markers: allMarkers, isFetching: isFetching || culturalFetching, layerCounts };
}
