import type { DetailResult } from './detail';
import { isDirectorySensitivePath } from './directoryVisibility';

/**
 * Edge cache for detail-route DATA, never for the page.
 *
 * A detail page (/city/:slug, /venues/:slug, /tags/:slug, …) costs one to
 * several Supabase round trips before the first HTML byte. Measured from a
 * datacenter on 2026-12-19, the first request for a detail path took ~1.0 s to
 * first byte and a repeat ~0.1 s; real visitors mostly hit the cold case, since
 * there are ~100k detail paths and few repeats per isolate.
 *
 * The HTML itself cannot be edge-cached: every document carries a fresh CSP
 * nonce (functions/_lib/securityHeaders.ts), and a cached nonce is a known
 * nonce. So this caches what `resolveDetailRoute` returns — meta, body,
 * JSON-LD, preloads — and the middleware still builds the document, with a new
 * nonce, on every request. Same split as publicHubLinks.ts.
 *
 * Signed-in and signed-out visitors are not distinguished because they do not
 * need to be: `resolveDetailRoute(env, path, locale)` never sees the request,
 * its cookies or its Authorization header, so its result was already identical
 * for everyone. Caching it changes how often it is computed, not what anyone
 * sees. Signed-in data in the SPA comes from Supabase directly, under RLS.
 *
 * Only a found row is cached. `null` means "not a detail path", "row not
 * found" OR "Supabase failed" (every builder catches and returns null), and a
 * cached false 404 would hide a working page for the whole TTL.
 *
 * Cost of the TTL: an edit, unpublish or safety-gate change reaches the
 * edge-rendered head/body up to DETAIL_CACHE_TTL_SECONDS later. People see
 * only the body's heading and lead paragraph, for the seconds before the SPA
 * replaces it with live data (src/utils/edgePreview.ts); what lags for longer
 * is the crawler/link-preview copy. The key includes the build id, so a deploy
 * starts clean.
 */
export const DETAIL_CACHE_TTL_SECONDS = 300;
/** Bump when DetailResult changes shape, so old entries are never parsed. */
const SCHEMA = 'v1';

interface CacheContext {
  request: Request;
  waitUntil: (promise: Promise<unknown>) => void;
}

function edgeCache(): Cache | null {
  const store = (globalThis as { caches?: { default?: Cache } }).caches;
  return store?.default ?? null;
}

/** The internal cache key. Exported for tests. */
export function detailCacheKey(
  origin: string,
  pathname: string,
  locale: string | null | undefined,
  buildKey: string | null,
): Request {
  const url = new URL(`/__detail-cache/${SCHEMA}${pathname}`, origin);
  url.searchParams.set('locale', locale || 'en');
  url.searchParams.set('build', buildKey || 'unversioned');
  // A bare Request: no cookies, no Authorization, nothing from the visitor.
  return new Request(url.toString());
}

function isDetailResult(value: unknown): value is DetailResult {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<DetailResult>;
  return (
    !!v.meta &&
    typeof v.meta === 'object' &&
    typeof v.body === 'string' &&
    typeof v.jsonLd === 'string'
  );
}

export async function cachedDetailRoute(
  context: CacheContext,
  pathname: string,
  locale: string | null | undefined,
  buildKey: string | null,
  load: () => Promise<DetailResult | null>,
): Promise<DetailResult | null> {
  if (isDirectorySensitivePath(pathname)) return load();
  const cache = edgeCache();
  if (!cache) return load();

  let key: Request;
  try {
    key = detailCacheKey(new URL(context.request.url).origin, pathname, locale, buildKey);
  } catch {
    return load();
  }

  try {
    const hit = await cache.match(key);
    if (hit) {
      const parsed: unknown = await hit.json();
      if (isDetailResult(parsed)) return parsed;
    }
  } catch {
    // A broken cache entry or an unavailable cache is a miss, never an error.
  }

  const detail = await load();
  if (detail && !detail.liveDirectoryPlace) {
    const entry = new Response(JSON.stringify(detail), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${DETAIL_CACHE_TTL_SECONDS}`,
      },
    });
    try {
      context.waitUntil(cache.put(key, entry).catch(() => {}));
    } catch {
      // Storing is best-effort; the visitor already has the result.
    }
  }
  return detail;
}
