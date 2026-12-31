/**
 * Viewport-aware fetching of point elements (venues, events, restrooms)
 * for the explore map. Returns a GeoJSON FeatureCollection suitable
 * for a MapLibre GeoJSON source with built-in clustering.
 *
 * Key features:
 *  - Fetches only within the current viewport bbox + padding
 *  - Debounces on moveend/zoomend (200ms)
 *  - Stale-request detection via generation counter (no AbortController noise)
 *  - LRU cache keyed by (zoomBucket, bboxKey, filtersHash)
 *  - Returns combined GeoJSON for all enabled point layer types
 */

// The gated debug logger, previously declared verbatim here as well as in
// `components/map/mapDebug` — opt in with
// `localStorage.setItem('qg:debug:map', '1')` to inspect the data flow in prod
// without redeploying.
import { mapDebug } from '@/components/map/mapDebug';
import { calculateDistanceKm } from '@/utils/calculateDistance';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Sentry from '@/lib/sentryClient';
import { supabase } from '@/integrations/supabase/client';
import { withLinkedCityNames } from '@/hooks/withLinkedCityNames';
import { untypedFrom } from '@/integrations/supabase/untyped';
import type { ExploreMapFilters, LayerType } from '@/hooks/useExploreMapData';
import { isOpenNow } from '@/utils/openingHours';
import { glyphKeyFor } from '@/components/map/mapIcons';
import {
  ENTITY_BULLET,
  areaColor,
  lineColor,
  lineFor,
  type MapLine,
  type MapStationEntity,
} from '@/components/map/mapDomain';
import {
  type Bbox,
  LRUCache,
  bboxExceedsPadded,
  bboxKey,
  clampBbox,
  filtersHash as computeFiltersHash,
  getZoomBucket,
  isBboxValid,
  padBbox,
  quantizeBbox,
} from '@/utils/mapViewport';

// ── Types ─────────────────────────────────────────────────────────────────────

/** Point layer types handled by this hook */
export const POINT_LAYER_TYPES: LayerType[] = [
  'venues',
  'events',
  'restrooms',
  'hotels',
  'cruising',
  'organizations',
];

export interface PointFeatureProps {
  id: string;
  pointType: LayerType;
  /**
   * The `ROUTE_BULLET_MAP` key for this entity — station identity (V/E/H/R).
   * Distinct from `line`: a community centre is bullet `V` on line `C`.
   */
  entity: MapStationEntity;
  /**
   * The map LINE this point rides.
   *
   * On the feature rather than derived, because the consumers that need it are
   * MapLibre EXPRESSIONS — the render filter and the cluster aggregates — and
   * an expression cannot call into JS. `summaryFromFeature` derives the same
   * value for the JS-side consumers (popup, hover card, departures board).
   *
   * `null` is reserved for an area entity rendered as a pin; this producer
   * fetches point layers only, so in practice it is always set.
   */
  line: MapLine | null;
  name: string;
  subtitle: string;
  color: string;
  linkTo: string;
  meta: string;
  /** Promoted from is_featured — drives the larger, ringed pin treatment. */
  featured: boolean;
  /** Open-now (venues) / happening-now or liveness=live (events) — drives the pulse. */
  live: boolean;
  /** Map-image id for the category glyph drawn on the pin (see mapGlyphs). */
  iconKey: string;
  /** Places this feature stands for: >1 on a pin that represents several
   *  places on one exact spot (pointStacks.ts). Set by the map, not fetched. */
  stack_count?: number;
  /** 1 on a cruising spot, which the map draws as a cloud. Set by the map. */
  cloud?: number;
  /** Tagged client-side in ExploreMap when the point is in the viewer's saved set. */
  favorited?: boolean;
}

export type PointFeature = GeoJSON.Feature<GeoJSON.Point, PointFeatureProps>;
type PointCollection = GeoJSON.FeatureCollection<GeoJSON.Point, PointFeatureProps>;

export interface ViewportPointsResult {
  geojson: PointCollection;
  totalCount: number;
  isFetching: boolean;
  layerCounts: Partial<Record<LayerType, number>>;
}

interface UseViewportPointsOptions {
  enabledLayers: LayerType[];
  filters?: ExploreMapFilters;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const DEBOUNCE_MS = 200;
/**
 * Hard ceiling on rows pulled per layer per viewport. Matches PostgREST's
 * `db-max-rows`, which was already truncating these queries silently — stating
 * it here makes the cap explicit rather than an invisible server default.
 * Lowering it is safe; raising it past db-max-rows has no effect.
 */
const VIEWPORT_POINT_LIMIT = 1000;
const EMPTY_FC: PointCollection = { type: 'FeatureCollection', features: [] };

// ── Cache ─────────────────────────────────────────────────────────────────────

const featureCache = new LRUCache<PointFeature[]>(48);

/**
 * Requests still in flight, by the same key as `featureCache`. On load the map
 * reports its viewport twice in quick succession, and both `doFetch` calls
 * landed before the first result was cached, so every layer's query went out
 * twice (measured on prod 2026-11-20: identical events and venues requests
 * 250 ms apart). A second caller now waits on the first request instead.
 */
const inflight = new Map<string, Promise<PointFeature[]>>();

function fetchOnce(ck: string, load: () => Promise<PointFeature[]>): Promise<PointFeature[]> {
  const pending = inflight.get(ck);
  if (pending) return pending;
  const p = load().then((features) => {
    featureCache.set(ck, features);
    return features;
  });
  inflight.set(ck, p);
  const clear = () => {
    if (inflight.get(ck) === p) inflight.delete(ck);
  };
  p.then(clear, clear);
  return p;
}

function cacheKey(type: string, bk: string, fh: string): string {
  return `${type}|${bk}|${fh}`;
}

// ── Retry helper ─────────────────────────────────────────────────────────────

async function withRetry<T>(fn: () => Promise<T>, retries = 1, delayMs = 1000): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (retries > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
      return withRetry(fn, retries - 1, delayMs);
    }
    throw err;
  }
}

// ── Supabase fetchers ─────────────────────────────────────────────────────────

interface OptimizedAsset {
  optimized_url?: string;
  thumbnail_url?: string;
}

/**
 * Batch-resolve the best R2-mirrored asset (optimized/thumbnail, prefer cover)
 * for a set of entity ids, mirroring useEntityImageAssets. The map's raw
 * `images[0]` URLs are external hotlinks that often 401/404/ORB-block; the
 * optimized copy is always reachable. Best-effort — never blocks the map.
 */
async function fetchOptimizedAssets(
  entityType: 'venue' | 'event',
  ids: string[],
): Promise<Map<string, OptimizedAsset>> {
  const map = new Map<string, OptimizedAsset>();
  if (!ids.length) return map;
  try {
    // Chunk ids: a zoomed-out viewport can hold 600+ venues, and one giant
    // in.() filter exceeds PostgREST's URL length limit (400).
    const CHUNK = 100;
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
    const results = await Promise.all(
      chunks.map((chunk) =>
        untypedFrom('image_asset_links')
          .select(
            'entity_id, role, image_assets!inner(optimized_url, thumbnail_url, optimization_status, status)',
          )
          .eq('entity_type', entityType)
          .in('entity_id', chunk)
          .eq('image_assets.status', 'active'),
      ),
    );
    type Row = {
      entity_id: string;
      role: string;
      image_assets: {
        optimized_url: string | null;
        thumbnail_url: string | null;
        optimization_status: string | null;
      };
    };
    const data = results.flatMap((r) => (r.error || !r.data ? [] : (r.data as unknown as Row[])));
    for (const row of data) {
      const ia = row.image_assets;
      if (!ia) continue;
      if (ia.optimization_status !== 'optimized' && ia.optimization_status !== 'cdn_optimized')
        continue;
      const existing = map.get(row.entity_id);
      if (existing && row.role !== 'cover') continue; // prefer cover, else first wins
      map.set(row.entity_id, {
        optimized_url: ia.optimized_url ?? undefined,
        thumbnail_url: ia.thumbnail_url ?? undefined,
      });
    }
  } catch {
    /* asset enrichment is optional — ignore failures */
  }
  return map;
}

async function fetchVenuesInBbox(
  bbox: Bbox,
  filters: ExploreMapFilters | undefined,
  /** Leave cruising out when the cruising layer is toggled separately. */
  excludeCruising = false,
): Promise<PointFeature[]> {
  // Featured and the rest are fetched separately instead of one
  // `order=is_featured.desc`: that sort forced Postgres to read every venue in
  // the bbox (~33k at world zoom, ~9s under RLS) to keep the top 1000, and
  // anon's 3s statement_timeout turned it into a 500 the map retried forever.
  // Unordered + LIMIT stops after ~3k rows. Same result order as before:
  // featured first, then the rest in arbitrary order (the old sort had no
  // tiebreaker either).
  // Signed-out visitors never see gated venues (RLS hides them). Saying so in
  // the query changes no result for them, but lets Postgres use the partial
  // index over public venues (venues_map_points_public_idx): ~38k index
  // entries to scan instead of ~94k. Signed-in users keep the gated venues.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const buildQuery = (featured: boolean) => {
    let query = supabase
      .from('venues')
      .select(
        'id, slug, name, category, latitude, longitude, city, country, is_featured, images, logo_url, hours, price_range',
      )
      .eq('is_featured', featured)
      .neq('data_source', 'refuge-restrooms')
      .neq('review_status', 'archived')
      .is('duplicate_of_id', null)
      .is('closed_at', null)
      // lat_f/lng_f are double-precision copies of latitude/longitude. Under
      // RLS Postgres uses a filter as an index condition only if its operator
      // is leakproof; numeric comparisons are not, float8 ones are. On the
      // numeric columns a city-sized view read every venue (~94k signed in).
      .not('lat_f', 'is', null)
      .not('lng_f', 'is', null)
      .gte('lat_f', bbox.south)
      .lte('lat_f', bbox.north)
      .gte('lng_f', bbox.west)
      .lte('lng_f', bbox.east)
      // PostgREST's db-max-rows silently caps this at 1000 with no error and no
      // header, so at world zoom the map was showing 1000 arbitrary rows out of
      // ~21k and reporting no truncation. Ask explicitly, so the cap is ours and
      // callers can detect that they hit it.
      .limit(VIEWPORT_POINT_LIMIT);

    if (!session) query = query.eq('safety_gated', false);
    if (filters?.category) query = query.eq('category', filters.category);
    else if (excludeCruising) query = query.neq('category', 'cruising');
    if (filters?.tags?.length) query = query.overlaps('tags', filters.tags);
    if (filters?.search) {
      query = query.or(
        `name.ilike.%${filters.search}%,description.ilike.%${filters.search}%,address.ilike.%${filters.search}%`,
      );
    }
    return query;
  };

  const [featuredRes, restRes] = await Promise.all([buildQuery(true), buildQuery(false)]);
  if (featuredRes.error) throw featuredRes.error;
  if (restRes.error) throw restRes.error;
  const data = [...(featuredRes.data ?? []), ...(restRes.data ?? [])].slice(
    0,
    VIEWPORT_POINT_LIMIT,
  );

  const assets = await fetchOptimizedAssets(
    'venue',
    (data ?? []).map((v: Record<string, unknown>) => String(v.id)),
  );

  return (data ?? []).map((v: Record<string, unknown>) => {
    const images = Array.isArray(v.images) ? (v.images as string[]) : [];
    const logoUrl = typeof v.logo_url === 'string' ? v.logo_url : undefined;
    const isLogo = Boolean(logoUrl);
    // Logo-first: when a brand logo exists, show it (contained) and skip the
    // optimized/thumbnail cover-photo assets — those are not the logo.
    const asset = isLogo ? undefined : assets.get(String(v.id));
    const openNow = isOpenNow(v.hours);
    const featured = Boolean(v.is_featured);
    return {
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [Number(v.longitude), Number(v.latitude)] },
      properties: {
        id: `venue-${v.id}`,
        pointType: 'venues' as const,
        entity: ENTITY_BULLET.venues,
        // The only fetcher whose line is not static: `venues` splits across
        // M / C / T by category (community_center + toilet → C, hotel → T).
        line: lineFor('venues', v.category as string | undefined),
        name: v.name ?? 'Venue',
        subtitle: v.category ?? '',
        color: lineColor(lineFor('venues', v.category as string | undefined) ?? 'M'),
        linkTo: v.slug ? `/venues/${v.slug}` : '',
        featured,
        live: openNow === true,
        iconKey: glyphKeyFor('venues', v.category as string | undefined),
        meta: JSON.stringify({
          city: v.city,
          country: v.country,
          category: v.category,
          featured,
          image: logoUrl ?? images[0] ?? undefined,
          isLogo,
          optimizedImage: asset?.optimized_url,
          thumbImage: asset?.thumbnail_url,
          openNow,
          priceRange: typeof v.price_range === 'number' ? v.price_range : undefined,
        }),
      },
    };
  });
}

const EVENT_POINT_COLUMNS =
  'id, slug, title, start_date, end_date, event_type, is_featured, images, liveness_status, trust_score, latitude, longitude, city, city_id, country_id, is_public, safety_gated, gated_location_private';

/**
 * Future events inside `bbox`, filtered on the server.
 *
 * An event's location is its own coordinates, or its venue's when it has
 * none, and PostgREST cannot OR a column against an embedded one. So this
 * runs two queries and merges them:
 *   1. events whose own coordinates are inside the bbox (~95% of rows);
 *   2. events with no coordinates of their own whose venue is inside it.
 *
 * Until 2026-11-20 there was no server-side bbox at all: it fetched the
 * soonest 1000 future events WORLDWIDE and filtered in JS. With 10,100 future
 * events on prod, a city viewport showed whichever of the planet's next 1000
 * happened to fall inside it, and every load pulled 576 KB — three times,
 * because the cache key carries the bbox the query ignored.
 *
 * With no date range, a recurring series shows its next date only, the rule
 * the /events feed applies (`fetchEventsPage` in useEvents.tsx). A reader who
 * picks a date range wants every date inside it, so the collapse is skipped.
 */
export async function fetchEventsInBbox(
  bbox: Bbox,
  filters: ExploreMapFilters | undefined,
): Promise<PointFeature[]> {
  const nowIso = new Date().toISOString();
  const build = (select: string) => {
    let query = supabase
      .from('events')
      .select(select)
      .eq('status', 'active')
      .is('duplicate_of_id', null)
      .gte('start_date', nowIso);
    if (filters?.search) {
      query = query.or(`title.ilike.%${filters.search}%,description.ilike.%${filters.search}%`);
    }
    if (filters?.dateRange) {
      query = query
        .gte('start_date', filters.dateRange.start)
        .lte('start_date', filters.dateRange.end);
    } else {
      query = query.eq('series_next', true).is('parent_event_id', null);
    }
    return query;
  };

  const ownCoords = build(`${EVENT_POINT_COLUMNS}, venues!events_venue_id_fkey(name)`)
    .gte('latitude', bbox.south)
    .lte('latitude', bbox.north)
    .gte('longitude', bbox.west)
    .lte('longitude', bbox.east)
    .order('is_featured', { ascending: false })
    .order('start_date', { ascending: true })
    .limit(VIEWPORT_POINT_LIMIT);

  const venueCoords = build(
    `${EVENT_POINT_COLUMNS}, venues!events_venue_id_fkey!inner(name, latitude, longitude)`,
  )
    .is('latitude', null)
    .gte('venues.latitude', bbox.south)
    .lte('venues.latitude', bbox.north)
    .gte('venues.longitude', bbox.west)
    .lte('venues.longitude', bbox.east)
    .order('is_featured', { ascending: false })
    .order('start_date', { ascending: true })
    .limit(VIEWPORT_POINT_LIMIT);

  const [a, b] = await Promise.all([ownCoords, venueCoords]);
  if (a.error) throw a.error;
  if (b.error) throw b.error;
  const seen = new Set<string>();
  const merged = [...((a.data ?? []) as unknown[]), ...((b.data ?? []) as unknown[])].filter(
    (row) => {
      const id = String((row as { id: unknown }).id);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    },
  ) as Record<string, unknown>[];
  const data = await withLinkedCityNames(
    merged as (Record<string, unknown> & { city?: string | null; city_id?: string | null })[],
  );

  // Keep only events with a usable location inside the bbox.
  const rows = (data ?? [])
    .map((e: Record<string, unknown>) => {
      let lat = e.latitude;
      let lng = e.longitude;
      if (lat == null && e.venues) {
        lat = e.venues.latitude;
        lng = e.venues.longitude;
      }
      if (lat == null || lng == null) return null;
      if (lat < bbox.south || lat > bbox.north || lng < bbox.west || lng > bbox.east) return null;
      return { e, lat: Number(lat), lng: Number(lng) };
    })
    .filter(Boolean) as { e: Record<string, unknown>; lat: number; lng: number }[];

  // Social-proof: going-count per event (best-effort; never blocks the map).
  const goingById = new Map<string, number>();
  const ids = rows.map((r) => String(r.e.id));
  const assets = await fetchOptimizedAssets('event', ids);
  if (ids.length) {
    try {
      const { data: counts } = await supabase.rpc('event_attendee_counts', { event_ids: ids });
      for (const c of (counts ?? []) as { event_id: string; going_count: number }[]) {
        if (c.going_count > 0) goingById.set(c.event_id, c.going_count);
      }
    } catch {
      /* attendee counts are optional — ignore failures */
    }
  }

  return rows.map(({ e, lat, lng }) => {
    const dateStr = e.start_date ? new Date(e.start_date).toLocaleDateString() : '';
    const images = Array.isArray(e.images) ? (e.images as string[]) : [];
    const now = Date.now();
    const startMs = e.start_date ? Date.parse(e.start_date as string) : NaN;
    const endMs = e.end_date ? Date.parse(e.end_date as string) : NaN;
    // "Happening now": within the start/end window, or flagged live, or
    // starting within the next 24h (a near-term event reads as alive).
    const happeningNow =
      e.liveness_status === 'live' ||
      (!Number.isNaN(startMs) && !Number.isNaN(endMs) && startMs <= now && endMs >= now) ||
      (!Number.isNaN(startMs) && startMs >= now && startMs - now < 24 * 60 * 60 * 1000);
    const featured = Boolean(e.is_featured);
    const asset = assets.get(String(e.id));
    return {
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [Number(lng), Number(lat)] },
      properties: {
        id: `event-${e.id}`,
        pointType: 'events' as const,
        entity: ENTITY_BULLET.events,
        line: lineFor('events'),
        name: e.title ?? 'Event',
        subtitle: dateStr,
        color: lineColor('E'),
        linkTo: e.slug ? `/events/${e.slug}` : '',
        featured,
        live: happeningNow,
        iconKey: glyphKeyFor('events'),
        meta: JSON.stringify({
          startDate: e.start_date,
          eventType: e.event_type,
          venueName: e.venues?.name,
          city: e.city,
          image: images[0] ?? undefined,
          optimizedImage: asset?.optimized_url,
          thumbImage: asset?.thumbnail_url,
          trustScore: typeof e.trust_score === 'number' ? e.trust_score : undefined,
          attendeeCount: goingById.get(String(e.id)),
        }),
      },
    };
  }) as PointFeature[];
}

async function fetchHotelsInBbox(bbox: Bbox): Promise<PointFeature[]> {
  const { data, error } = await supabase
    .from('hotels')
    .select('id, slug, name, hotel_type, latitude, longitude, city, country, featured')
    .not('latitude', 'is', null)
    .not('longitude', 'is', null)
    .gte('latitude', bbox.south)
    .lte('latitude', bbox.north)
    .gte('longitude', bbox.west)
    .lte('longitude', bbox.east);
  if (error) throw error;
  return (data ?? []).map((h: Record<string, unknown>) => ({
    type: 'Feature' as const,
    geometry: { type: 'Point' as const, coordinates: [Number(h.longitude), Number(h.latitude)] },
    properties: {
      id: `hotel-${h.id}`,
      pointType: 'hotels' as const,
      entity: ENTITY_BULLET.hotels,
      line: lineFor('hotels'),
      name: (h.name as string) ?? 'Hotel',
      subtitle: (h.hotel_type as string) ?? '',
      color: lineColor('T'),
      linkTo: h.slug ? `/hotels/${h.slug}` : '',
      featured: Boolean(h.featured),
      live: false,
      iconKey: glyphKeyFor('hotels'),
      meta: JSON.stringify({
        city: h.city,
        country: h.country,
        hotel_type: h.hotel_type,
        featured: h.featured,
      }),
    },
  }));
}

/** Organisations that are parties in their own right. Venue-identity orgs
 *  (minted above each venue) are skipped: their venue is already a pin. */
async function fetchOrganizationsInBbox(bbox: Bbox): Promise<PointFeature[]> {
  const { data, error } = await supabase
    .from('organizations')
    .select('id, slug, name, latitude, longitude, logo_url, roles, primary_venue_id')
    .eq('status', 'active')
    .not('latitude', 'is', null)
    .not('longitude', 'is', null)
    .gte('latitude', bbox.south)
    .lte('latitude', bbox.north)
    .gte('longitude', bbox.west)
    .lte('longitude', bbox.east)
    .limit(VIEWPORT_POINT_LIMIT);
  if (error) throw error;
  return (data ?? [])
    .filter(
      (o: Record<string, unknown>) =>
        !(Array.isArray(o.roles) && o.roles.includes('venue') && o.primary_venue_id),
    )
    .map((o: Record<string, unknown>) => ({
      type: 'Feature' as const,
      geometry: {
        type: 'Point' as const,
        coordinates: [Number(o.longitude), Number(o.latitude)],
      },
      properties: {
        id: `organization-${o.id}`,
        pointType: 'organizations' as const,
        entity: ENTITY_BULLET.organizations,
        line: lineFor('organizations'),
        name: (o.name as string) ?? 'Organisation',
        subtitle: '',
        color: lineColor('C'),
        linkTo: o.slug ? `/organizations/${o.slug}` : '',
        featured: false,
        live: false,
        iconKey: glyphKeyFor('organizations'),
        meta: JSON.stringify({
          image: typeof o.logo_url === 'string' ? o.logo_url : undefined,
          isLogo: typeof o.logo_url === 'string',
        }),
      },
    }));
}

async function fetchRestroomsInBbox(bbox: Bbox): Promise<PointFeature[]> {
  // Rounded to 0.1° (~11 km) so nearby viewports hit the edge function's cache
  // instead of the slow upstream API.
  const lat = Math.round(((bbox.south + bbox.north) / 2) * 10) / 10;
  const lng = Math.round(((bbox.west + bbox.east) / 2) * 10) / 10;

  // Refuge API caps per_page at 100; higher values 400 (→ edge fn used to 500).
  const { data, error } = await supabase.functions.invoke('get-refuge-restrooms', {
    body: { lat, lng, per_page: 100 },
  });
  if (error) throw error;

  return ((data ?? []) as Record<string, unknown>[])
    .filter((r) => typeof r.latitude === 'number' && typeof r.longitude === 'number')
    .filter(
      (r) =>
        r.latitude >= bbox.south &&
        r.latitude <= bbox.north &&
        r.longitude >= bbox.west &&
        r.longitude <= bbox.east,
    )
    .map((r) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [Number(r.longitude), Number(r.latitude)] },
      properties: {
        id: `restroom-${r.id}`,
        pointType: 'restrooms' as const,
        entity: ENTITY_BULLET.restrooms,
        line: lineFor('restrooms'),
        name: r.name || `Restroom at ${r.street || 'Unknown'}`,
        subtitle: [r.city, r.state].filter(Boolean).join(', '),
        color: lineColor('C'),
        linkTo: '',
        featured: false,
        live: false,
        iconKey: glyphKeyFor('restrooms'),
        meta: JSON.stringify({ accessible: r.accessible, unisex: r.unisex }),
      },
    }));
}

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useViewportPoints({
  enabledLayers,
  filters,
}: UseViewportPointsOptions): ViewportPointsResult & {
  onViewportChange: (bbox: Bbox, zoom: number) => void;
} {
  const [geojson, setGeojson] = useState<PointCollection>(EMPTY_FC);
  const [isFetching, setIsFetching] = useState(false);
  const [layerCounts, setLayerCounts] = useState<Partial<Record<LayerType, number>>>({});

  // Generation counter: incremented on each fetch, stale results are discarded
  const genRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRawBboxRef = useRef<Bbox | null>(null);
  const lastZoomRef = useRef<number>(2);

  const enabledRef = useRef(enabledLayers);
  // eslint-disable-next-line react-hooks/refs -- "latest value" ref pattern; doFetch (defined below) reads .current.
  enabledRef.current = enabledLayers;
  const filtersRef = useRef(filters);
  // eslint-disable-next-line react-hooks/refs -- "latest value" ref pattern; doFetch (defined below) reads .current.
  filtersRef.current = filters;

  const doFetch = useCallback(async (rawBbox: Bbox, zoom: number) => {
    const enabled = enabledRef.current.filter((l) => POINT_LAYER_TYPES.includes(l));
    if (enabled.length === 0) {
      setGeojson(EMPTY_FC);
      setLayerCounts({});
      return;
    }

    // Clamp to valid geo ranges — guards against MapLibre garbage on init/certain devices
    const bbox = clampBbox(rawBbox);

    // Bump generation — any in-flight request with an older gen will be discarded
    const gen = ++genRef.current;

    const bucket = getZoomBucket(zoom);
    const padded = padBbox(bbox, 0.15);
    const quantized = quantizeBbox(padded, bucket);
    const bk = bboxKey(quantized);
    const fh = computeFiltersHash(filtersRef.current ?? {});

    mapDebug('fetch:start', { enabled, gen, bucket, bk });
    setIsFetching(true);

    // Per-layer results, published as each layer lands. Waiting for every
    // layer meant one slow source (the Refuge restrooms relay takes ~5s)
    // held back every pin, and a pan during that wait discarded the lot.
    const byLayer = new Map<LayerType, PointFeature[]>();

    try {
      const promises: Promise<void>[] = [];

      for (const type of enabled) {
        const noCruising = type === 'venues' && enabled.includes('cruising');
        const ck = cacheKey(noCruising ? 'venues:nc' : type, bk, fh);
        const cached = featureCache.get(ck);
        if (cached) {
          byLayer.set(type, cached);
          continue;
        }

        const p = (async () => {
          try {
            const features = await fetchOnce(ck, async () => {
              switch (type) {
                case 'venues':
                  return withRetry(() =>
                    fetchVenuesInBbox(quantized, filtersRef.current, noCruising),
                  );
                case 'cruising':
                  return withRetry(() =>
                    fetchVenuesInBbox(quantized, { ...filtersRef.current, category: 'cruising' }),
                  );
                case 'organizations':
                  return withRetry(() => fetchOrganizationsInBbox(quantized));
                case 'events':
                  return withRetry(() => fetchEventsInBbox(quantized, filtersRef.current));
                case 'restrooms':
                  return withRetry(() => fetchRestroomsInBbox(quantized));
                case 'hotels':
                  return withRetry(() => fetchHotelsInBbox(quantized));
              }
              return [];
            });
            byLayer.set(type, features);
          } catch (layerErr) {
            // Isolate per-layer failures. A single flaky source (e.g. the
            // get-refuge-restrooms edge function returning 500) must NOT blank
            // the whole map — previously one rejection failed the Promise.all
            // and discarded every layer's results. Count it as 0 and let the
            // other layers render.
            byLayer.set(type, []);
            console.error(
              `[useViewportPoints] ${type} fetch failed:`,
              layerErr instanceof Error ? layerErr.message : layerErr,
            );
          }
          publish();
        })();

        promises.push(p);
      }

      // Show whatever is already available (cache hits) right away.
      if (byLayer.size > 0) publish();
      await Promise.all(promises);
      if (gen === genRef.current) lastRawBboxRef.current = bbox;
    } catch (err: unknown) {
      if (gen !== genRef.current) return; // Stale error — ignore
      console.error('[useViewportPoints] fetch error:', err instanceof Error ? err.message : err);
    } finally {
      if (gen === genRef.current) setIsFetching(false);
    }

    function publish() {
      // Discard if a newer fetch has started while we were waiting
      if (gen !== genRef.current) {
        mapDebug('fetch:stale', { gen, current: genRef.current });
        return;
      }
      const allFeatures: PointFeature[] = [];
      const counts: Partial<Record<LayerType, number>> = {};
      for (const [type, features] of byLayer) {
        allFeatures.push(...features);
        counts[type] = features.length;
      }

      // Re-resolve every feature's colour, unconditionally.
      //
      // The `palette` override this used to read is gone: its stated purpose
      // was to keep a MapShell instance (pride palette) from inheriting a
      // legacy ExploreMap's base palette, and the pride palette was deleted in
      // the 2026-06-25 monochrome refactor — the only caller passed
      // `LAYER_COLORS`, i.e. the identity.
      //
      // The remap still has to happen, for a reason that does survive:
      // `lineColor` reads LIVE CSS custom properties, the LRU cache is a
      // module singleton, and `/admin/design` can repaint a track at runtime.
      // A cached feature therefore holds whatever colour was resolved when it
      // was fetched, which may no longer be the current one.
      //
      // Keyed by LINE, not layer — this is where a community centre stops
      // being pink and becomes green. A null line (an area entity drawn as a
      // pin) takes ink, matching what `LAYER_COLORS` gives the area layers.
      for (const f of allFeatures) {
        const line = f.properties.line;
        f.properties.color = line ? lineColor(line) : areaColor();
      }

      // "Near me" radius filter: applied client-side across all layers so a
      // single control narrows every point type at once. Counts are
      // recomputed from the kept features so the layer panel + result pill
      // reflect the filtered set, not the pre-filter fetch.
      let finalFeatures = allFeatures;
      const nm = filtersRef.current?.nearMe;
      if (nm) {
        finalFeatures = allFeatures.filter(
          (f) =>
            calculateDistanceKm(
              nm.lat,
              nm.lng,
              f.geometry.coordinates[1],
              f.geometry.coordinates[0],
            ) <= nm.radiusKm,
        );
        for (const k of Object.keys(counts) as LayerType[]) counts[k] = 0;
        for (const f of finalFeatures) {
          const pt = f.properties.pointType;
          counts[pt] = (counts[pt] ?? 0) + 1;
        }
      }

      // "Open now" filter: keep only currently-open venues / happening-now
      // events (the promoted `live` flag). Counts recomputed from the kept set.
      if (filtersRef.current?.openNow) {
        finalFeatures = finalFeatures.filter((f) => f.properties.live === true);
        for (const k of Object.keys(counts) as LayerType[]) counts[k] = 0;
        for (const f of finalFeatures) {
          const pt = f.properties.pointType;
          counts[pt] = (counts[pt] ?? 0) + 1;
        }
      }

      mapDebug('fetch:resolve', { gen, features: finalFeatures.length, counts });
      // Diagnostic breadcrumb. If pins ever silently stop rendering in
      // prod, the Sentry trail will show "fetch returned N venues" so
      // we know whether the bug is in the data path or the renderer.
      Sentry.addBreadcrumb({
        category: 'venues-map',
        level: 'info',
        message: 'viewport-fetch',
        data: { features: finalFeatures.length, zoom, counts },
      });
      setGeojson({ type: 'FeatureCollection', features: finalFeatures });
      setLayerCounts(counts);
    }
  }, []);

  const onViewportChange = useCallback(
    (bbox: Bbox, zoom: number) => {
      if (!isBboxValid(bbox)) return;

      const prevBucket = getZoomBucket(lastZoomRef.current);
      const newBucket = getZoomBucket(zoom);
      lastZoomRef.current = zoom;

      // Skip refetch if still inside padded region and zoom bucket unchanged
      if (
        lastRawBboxRef.current &&
        prevBucket === newBucket &&
        !bboxExceedsPadded(bbox, padBbox(lastRawBboxRef.current, 0.15))
      ) {
        return;
      }

      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => doFetch(bbox, zoom), DEBOUNCE_MS);
    },
    [doFetch],
  );

  // Refetch when layers or filters change (stabilized to avoid infinite loops)
  const layersKey = enabledLayers.slice().sort().join(',');
  const filtersKey = computeFiltersHash(filters ?? {});
  useEffect(() => {
    if (lastRawBboxRef.current) {
      doFetch(lastRawBboxRef.current, lastZoomRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layersKey, filtersKey]);

  // Cleanup debounce timer
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  return {
    geojson,
    totalCount: geojson.features.length,
    isFetching,
    layerCounts,
    onViewportChange,
  };
}
