import {
  HOME_FALLBACK_CITY_SLUG,
  HOME_HERO_SIZES,
  HOME_HERO_WIDTHS,
} from '../../src/components/home/subway/homeHeroImage';
import {
  CITY_PHOTOS_FILTERS,
  CITY_PHOTOS_SELECT,
  dedupeCityPhotos,
  firstHeroPhotoUrl,
  type CityPhotoRow,
} from '../../src/lib/images/cityPhotos';
import {
  EDGE_REGION_META,
  parseEdgeRegionHint,
  serializeEdgeRegionHint,
  type EdgeRegionHint,
} from '../../src/lib/edgeRegionHint';
import { attr, cityOrCountryHeroUrl, heroImagePreload } from './heroPreload';

/**
 * Preload for the homepage hero photo, the page's LCP element.
 *
 * Lighthouse mobile (2026-12-19) put 8.2 s of the homepage's LCP (13.5 s) in
 * "load delay": the photo depends on the visitor's region, which the SPA works
 * out from /api/geo plus two lookups, so nothing can request it until the
 * JavaScript has run and those have returned.
 *
 * The edge already knows the visitor's coarse location (`request.cf`), which is
 * exactly what /api/geo returns, so it can run the same steps first:
 *
 *   1. the IP rung of src/hooks/useIntentLocation.ts — the country by code,
 *      then a city of that name INSIDE that country, most populous first (the
 *      country is the second signal that keeps Portland ME off Portland OR);
 *   2. no city → HOME_FALLBACK_CITY_SLUG, as HomeCityFeature does;
 *   3. the city row and its gallery, picked with the SPA's own functions
 *      (resolveEntityImage, dedupeCityPhotos, firstHeroPhotoUrl);
 *   4. a preload tag with the srcset and sizes the hero renders with.
 *
 * WHEN IT IS WRONG: the homepage ladder puts a session override, a live trip
 * and the profile's home city ABOVE the IP rung, and none of them is visible
 * here (they live in the browser and in the signed-in session). For those
 * visitors the preload is a wasted image download. A first-time, signed-out
 * visitor — the cold load this exists for — has none of them.
 *
 * The same answer also goes into the page as `<meta name="qg-ip-region">`
 * (src/lib/edgeRegionHint.ts), so the SPA's IP rung uses it instead of
 * repeating /api/geo and the two lookups. Lighthouse CI blocks /api/geo
 * (lighthouserc.json) but not this, so once the cache is warm its homepage
 * runs feature the runner's IP city rather than the fallback.
 *
 * Every lookup uses the anon key, so row-level security matches a signed-out
 * browser. Results are cached per (country, city) for TTL_MS in the isolate and
 * in the colo's edge cache. A miss never holds the page up: the lookup runs
 * after the response, so the FIRST visitor from a location in each TTL gets no
 * preload and warms it for the rest.
 */

interface Env {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

interface Context {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface CfGeo {
  city?: string;
  country?: string;
}

const TTL_MS = 10 * 60_000;
const FETCH_TIMEOUT_MS = 3000;
const MEMO_LIMIT = 500;

const memo = new Map<string, { head: HomeHeroHead; expiresAt: number }>();

/** Test hook. */
export function resetHomeHeroMemoForTests(): void {
  memo.clear();
}

/** Whether a request will render the homepage hero: `/`, tracking tags only. */
export function rendersHomeHero(basePath: string, search: URLSearchParams): boolean {
  if (basePath !== '/' && basePath !== '') return false;
  for (const key of search.keys()) {
    if (!key.startsWith('utm_')) return false;
  }
  return true;
}

/** A PostgREST read. Throws when the read fails, so a failure is never cached
 *  as an answer (it would pin a wrong preload, or none, for the whole TTL). */
type Fetcher = (path: string, params: [string, string][]) => Promise<unknown[]>;

function restFetcher(env: Env): Fetcher | null {
  const base = env.SUPABASE_URL?.replace(/\/+$/, '');
  const key = env.SUPABASE_ANON_KEY;
  if (!base || !key) return null;
  return async (path, params) => {
    const url = `${base}/rest/v1/${path}?${new URLSearchParams(params).toString()}`;
    const res = await fetch(url, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    const rows = (await res.json()) as unknown;
    if (!Array.isArray(rows)) throw new Error(`${path}: not a list`);
    return rows;
  };
}

/**
 * The IP rung's answer for this location, exactly as src/hooks/useIntentLocation.ts
 * computes it from /api/geo: the country by code (exactly one row, as
 * maybeSingle), then the most populous city of that name INSIDE that country.
 * The country is the second signal that keeps Portland ME off Portland OR.
 */
export async function homeHeroRegion(get: Fetcher, geo: CfGeo): Promise<EdgeRegionHint> {
  const cityName = geo.city ?? null;
  const countryCode = geo.country ?? null;
  const none: EdgeRegionHint = {
    cityId: null,
    citySlug: null,
    cityName: null,
    countryCode,
    countryId: null,
    inferred: false,
  };
  // Without both signals the SPA declines to guess.
  if (!cityName || !countryCode) return none;
  const countries = await get('countries', [
    ['select', 'id,code'],
    ['code', `ilike.${countryCode}`],
  ]);
  const country =
    countries.length === 1 ? (countries[0] as { id?: string; code?: string | null }) : null;
  if (!country?.id) return none;
  const cities = await get('cities', [
    ['select', 'id,name,slug'],
    ['duplicate_of_id', 'is.null'],
    ['country_id', `eq.${country.id}`],
    ['name', `ilike.${cityName}`],
    ['slug', 'not.is.null'],
    ['order', 'population.desc.nullslast'],
    ['limit', '1'],
  ]);
  const city = cities[0] as { id?: string; name?: string; slug?: string } | undefined;
  const code = country.code ?? countryCode;
  if (city?.id && city.slug && city.name) {
    return {
      cityId: city.id,
      citySlug: city.slug,
      cityName: city.name,
      countryCode: code,
      countryId: country.id,
      inferred: true,
    };
  }
  // The country resolved but the city did not: keep the country.
  return { ...none, countryCode: code, countryId: country.id, inferred: true };
}

/** The slug the homepage hero will feature for this IP location. */
export async function homeHeroCitySlug(get: Fetcher, geo: CfGeo): Promise<string> {
  return (await homeHeroRegion(get, geo)).citySlug || HOME_FALLBACK_CITY_SLUG;
}

const CITY_SELECT = 'id,image_url,curated_image_url,image_flagged,shell_status,duplicate_of_id';

/** The first hero photo for a city slug, by the SPA's own rules. */
export async function homeHeroPhotoUrl(get: Fetcher, slug: string): Promise<string | null> {
  const bySlug = await get('cities', [
    ['select', CITY_SELECT],
    ['slug', `eq.${slug}`],
  ]);
  let city = (bySlug[0] ?? null) as Record<string, unknown> | null;
  // useOptimizedCity follows a merge to the survivor.
  if (city && typeof city.duplicate_of_id === 'string') {
    const canonical = await get('cities', [
      ['select', CITY_SELECT],
      ['id', `eq.${city.duplicate_of_id}`],
    ]);
    city = (canonical[0] as Record<string, unknown> | undefined) ?? city;
  }
  // A ghost city renders no hero photo.
  if (!city || typeof city.id !== 'string' || city.shell_status === 'ghost') return null;
  const gallery = await get('image_asset_links', [
    ['select', CITY_PHOTOS_SELECT],
    ['entity_type', 'eq.city'],
    ['entity_id', `eq.${city.id}`],
    ...CITY_PHOTOS_FILTERS.map(([column, op, value]): [string, string] => [
      column,
      `${op}.${value}`,
    ]),
    ['order', 'sort_order'],
  ]);
  return firstHeroPhotoUrl(
    cityOrCountryHeroUrl('city', city),
    dedupeCityPhotos(gallery as CityPhotoRow[]),
  );
}

export interface HomeHeroHead {
  /** `<link rel="preload" as="image">`, or null when nothing can be preloaded. */
  preload: string | null;
  /** The IP rung's answer, for `<meta name="qg-ip-region">`. */
  region: EdgeRegionHint;
}

export async function computeHomeHero(get: Fetcher, geo: CfGeo): Promise<HomeHeroHead> {
  const region = await homeHeroRegion(get, geo);
  const url = await homeHeroPhotoUrl(get, region.citySlug || HOME_FALLBACK_CITY_SLUG);
  return { preload: heroImagePreload(url, HOME_HERO_SIZES, HOME_HERO_WIDTHS), region };
}

export async function computeHomeHeroPreload(get: Fetcher, geo: CfGeo): Promise<string | null> {
  return (await computeHomeHero(get, geo)).preload;
}

/** The `<meta>` tag carrying the region hint. */
export function regionHintMeta(region: EdgeRegionHint): string {
  return `<meta name="${EDGE_REGION_META}" content="${attr(serializeEdgeRegionHint(region))}">`;
}

function memoKey(geo: CfGeo): string {
  return `${(geo.country ?? '').toUpperCase()}|${(geo.city ?? '').toLowerCase()}`;
}

function parseStored(text: string): HomeHeroHead | null {
  try {
    const value = JSON.parse(text) as { preload?: unknown; region?: unknown };
    const region = parseEdgeRegionHint(JSON.stringify(value.region ?? null));
    if (!region) return null;
    return { preload: typeof value.preload === 'string' ? value.preload : null, region };
  } catch {
    return null;
  }
}

/** This visitor's homepage head additions, or null. Never throws, never waits. */
export async function homeHeroPreload(
  context: Context,
  buildKey: string | null,
): Promise<HomeHeroHead | null> {
  const get = restFetcher(context.env);
  if (!get) return null;
  const geo = (context.request.cf ?? {}) as CfGeo;
  const key = memoKey(geo);
  const now = Date.now();
  const hit = memo.get(key);
  if (hit && hit.expiresAt > now) return hit.head;

  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default ?? null;
  let cacheKey: Request | null = null;
  try {
    // v2: the entry holds the region as well as the preload.
    const url = new URL('/__home-hero/v2', context.request.url);
    url.searchParams.set('geo', key);
    url.searchParams.set('build', buildKey ?? 'unversioned');
    cacheKey = new Request(url.toString());
  } catch {
    cacheKey = null;
  }

  const remember = (head: HomeHeroHead) => {
    if (memo.size >= MEMO_LIMIT) memo.delete(memo.keys().next().value as string);
    memo.set(key, { head, expiresAt: Date.now() + TTL_MS });
  };

  if (cache && cacheKey) {
    try {
      const stored = await cache.match(cacheKey);
      const head = stored ? parseStored(await stored.text()) : null;
      if (head) {
        remember(head);
        return head;
      }
    } catch {
      // A broken cache is a miss.
    }
  }

  const work = computeHomeHero(get, geo).then(
    (head) => {
      remember(head);
      if (cache && cacheKey) {
        const entry = new Response(JSON.stringify(head), {
          headers: { 'Cache-Control': `public, max-age=${TTL_MS / 1000}` },
        });
        context.waitUntil(cache.put(cacheKey, entry).catch(() => {}));
      }
    },
    () => {},
  );
  // Never hold the response for this: a miss costs four sequential Supabase
  // reads (measured ~1-3 s from a local edge), and a later first byte delays
  // the text-first paint, which is worth more than the photo. The lookup runs
  // after the response and the next visitor from this location gets it.
  context.waitUntil(work);
  return null;
}
