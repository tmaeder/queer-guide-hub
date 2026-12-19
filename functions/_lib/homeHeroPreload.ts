import {
  CITY_PHOTO_SELECT,
  HOME_HERO_SIZES,
  HOME_HERO_WIDTHS,
  dedupeCityPhotos,
  homeHeroSlides,
  type CityPhotoRow,
  type HomeHeroCity,
} from '../../src/components/home/subway/homeHeroImage';
import { HOME_FALLBACK_CITY_SLUG } from '../../src/components/home/homeFallbackCity';
import { heroImagePreload } from './heroPreload';

/**
 * Preload for the homepage city hero (HomeCityFeature), the page's LCP element.
 *
 * Lighthouse mobile (2026-12-19): LCP 5.3 s, of which 2.1 s was "resource load
 * delay" — the photo was only requested after the JS graph, the region ladder,
 * the city query and the gallery query had run, one after another.
 *
 * The edge repeats the signed-out ladder: the visitor's IP city (the same
 * country-first lookup useIntentLocation runs against `request.cf`), else the
 * fallback city, then the photo homeHeroSlides would open on. Everything is read
 * with the anon key, memoized per isolate, and bounded by a short timeout: a
 * loading hint may never hold up the page.
 *
 * What it cannot see: a signed-in visitor's trip or home city, or a region they
 * picked this session (both live in the browser). For them the preload may be a
 * different photo than the one the page shows — one wasted image request,
 * against 2 s of LCP for every first visit.
 */

interface Env {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

export interface CfLocation {
  city?: string | null;
  country?: string | null;
}

interface CityRow extends HomeHeroCity {
  id: string;
  slug?: string | null;
  shell_status?: string | null;
  duplicate_of_id?: string | null;
}

const TTL_MS = 10 * 60_000;
const FAILURE_TTL_MS = 30_000;
const FETCH_TIMEOUT_MS = 1500;
/** Longest the homepage response waits for a cold lookup. */
const WAIT_MS = 350;
const MAX_ENTRIES = 500;

const CITY_SELECT =
  'id,slug,image_url,curated_image_url,image_flagged,image_metadata,shell_status,duplicate_of_id';

const memo = new Map<string, { value: unknown; expiresAt: number }>();

/** Test hook: forget the in-isolate cache. */
export function resetHomeHeroCacheForTests(): void {
  memo.clear();
}

/**
 * Whether a request renders the homepage hero. Any query parameter other than
 * tracking tags skips the preload, as for /venues.
 */
export function rendersHomeHero(basePath: string, search: URLSearchParams): boolean {
  if (basePath !== '/' && basePath !== '') return false;
  for (const key of search.keys()) {
    if (!key.startsWith('utm_')) return false;
  }
  return true;
}

function rest(env: Env, table: string, params: Record<string, string>): string {
  const base = env.SUPABASE_URL!.replace(/\/+$/, '');
  return `${base}/rest/v1/${table}?${new URLSearchParams(params).toString()}`;
}

async function getRows<T>(env: Env, url: string): Promise<T[]> {
  const key = env.SUPABASE_ANON_KEY!;
  const res = await fetch(url, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const rows = (await res.json()) as T[];
  return Array.isArray(rows) ? rows : [];
}

export function countryUrl(env: Env, countryCode: string): string {
  return rest(env, 'countries', { select: 'id', code: `ilike.${countryCode}`, limit: '1' });
}

/**
 * The IP city, as useIntentLocation resolves it: the city must sit inside the
 * IP country (same-name collisions), the largest same-name row wins. Two steps,
 * like the client: an inner join filtered on `countries.code` measured 1.6-2.3 s
 * against ~0.3 s for the country lookup plus an `eq.country_id` city lookup.
 */
export function ipCityUrl(env: Env, cityName: string, countryId: string): string {
  return rest(env, 'cities', {
    select: CITY_SELECT,
    duplicate_of_id: 'is.null',
    country_id: `eq.${countryId}`,
    name: `ilike.${cityName}`,
    slug: 'not.is.null',
    order: 'population.desc.nullslast',
    limit: '1',
  });
}

export function citySlugUrl(env: Env, slug: string): string {
  return rest(env, 'cities', { select: CITY_SELECT, slug: `eq.${slug}`, limit: '1' });
}

export function cityPhotosUrl(env: Env, cityId: string): string {
  return rest(env, 'image_asset_links', {
    select: CITY_PHOTO_SELECT,
    entity_type: 'eq.city',
    entity_id: `eq.${cityId}`,
    'image_assets.status': 'eq.active',
    'image_assets.is_flagged': 'eq.false',
    'image_assets.access_level': 'eq.public',
    'image_assets.optimization_status': 'in.(optimized,cdn_optimized)',
    order: 'sort_order',
  });
}

/** The preload tag for the hero's first slide for `city`, or null. */
export function homeHeroPreloadFor(city: CityRow | null, photoRows: CityPhotoRow[]): string | null {
  // The page 404s a ghost and follows a merge; neither is worth guessing at.
  if (!city || city.shell_status === 'ghost' || city.duplicate_of_id) return null;
  const first = homeHeroSlides(city, dedupeCityPhotos(photoRows))[0];
  return heroImagePreload(first?.url, HOME_HERO_SIZES, HOME_HERO_WIDTHS);
}

/** In-isolate memo for one lookup step; failures are remembered briefly. */
async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = memo.get(key);
  if (hit && hit.expiresAt > now) return hit.value as T;
  try {
    const value = await load();
    remember(key, value, TTL_MS);
    return value;
  } catch (err) {
    remember(key, (hit?.value as T | undefined) ?? null, FAILURE_TTL_MS);
    throw err;
  }
}

function remember(key: string, value: unknown, ttl: number): void {
  if (memo.size >= MAX_ENTRIES) memo.delete(memo.keys().next().value as string);
  memo.set(key, { value, expiresAt: Date.now() + ttl });
}

/** The preload for one city row: its gallery decides the first slide. */
function tagForCity(env: Env, city: CityRow | null): Promise<string | null> {
  if (!city) return Promise.resolve(null);
  return cached(`tag:${city.id}`, async () =>
    homeHeroPreloadFor(city, await getRows<CityPhotoRow>(env, cityPhotosUrl(env, city.id))),
  );
}

async function resolve(env: Env, loc: CfLocation): Promise<string | null> {
  const name = loc.city?.trim();
  const code = loc.country?.trim();
  let city: CityRow | null = null;
  if (name && code) {
    const countryId = await cached(`country:${code.toLowerCase()}`, async () => {
      const row = (await getRows<{ id: string }>(env, countryUrl(env, code)))[0];
      return row?.id ?? null;
    });
    if (countryId) {
      city = await cached(`city:${countryId}|${name.toLowerCase()}`, async () => {
        return (await getRows<CityRow>(env, ipCityUrl(env, name, countryId)))[0] ?? null;
      });
    }
  }
  // No IP city: the region has no city, and the hero shows the fallback.
  if (!city) {
    city = await cached('fallback', async () => {
      return (await getRows<CityRow>(env, citySlugUrl(env, HOME_FALLBACK_CITY_SLUG)))[0] ?? null;
    });
  }
  return tagForCity(env, city);
}

/**
 * The `<link rel="preload">` for the homepage hero, or null. Never throws.
 *
 * Waits at most `WAIT_MS`: a cold lookup that runs longer still finishes in the
 * background (via `waitUntil`) and serves the next request from the memo, so a
 * slow database round trip never becomes the homepage's TTFB.
 */
export async function homeHeroPreload(
  env: Env,
  loc: CfLocation,
  waitUntil?: (p: Promise<unknown>) => void,
): Promise<string | null> {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return null;
  const work = resolve(env, loc).catch(() => null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((r) => {
    timer = setTimeout(() => r(null), WAIT_MS);
  });
  const value = await Promise.race([work, timeout]);
  clearTimeout(timer);
  if (value === null) waitUntil?.(work);
  return value;
}
