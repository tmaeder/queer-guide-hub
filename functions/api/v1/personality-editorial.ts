/**
 * GET /api/v1/personality-editorial?ids=<uuid,...>&lang=<xx>
 *
 * Edge-cached copy of the `personality_public_editorial` RPC, which the
 * /personalities list calls once per 24-card chunk. It was the second-hottest
 * query on the database (815,845 calls / 206,482 DB-seconds over 18.8 days,
 * docs/audits/2026-12-db-load-sync), and every visitor recomputed the same
 * rows on a CPU-starved instance.
 *
 * Safe to share between visitors: the function returns only `visibility =
 * 'public'` personalities and reads no caller identity (no auth.uid(), no JWT),
 * so anon and signed-in callers get identical rows. This endpoint calls it
 * with the anon key only and never forwards the visitor's Authorization header.
 *
 * Cached 10 minutes at the edge, keyed by the SORTED id set and the language,
 * so the same chunk requested in any order is one cache entry. A failure is
 * never cached and answers 502, and the client falls back to calling the RPC
 * directly, so the page degrades to the old behaviour rather than to nothing.
 */
import type { Env } from '../../_lib/sitemap';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LANG = /^[a-z]{2}$/;
export const MAX_IDS = 48;
export const EDGE_TTL_S = 600;

export function parseEditorialQuery(url: URL): { ids: string[]; lang: string } | null {
  const raw = (url.searchParams.get('ids') ?? '').toLowerCase();
  const ids = [
    ...new Set(
      raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].sort();
  if (ids.length === 0 || ids.length > MAX_IDS || !ids.every((id) => UUID.test(id))) return null;
  const lang = (url.searchParams.get('lang') ?? 'en').toLowerCase().split(/[-_]/)[0];
  if (!LANG.test(lang)) return null;
  return { ids, lang };
}

function json(body: unknown, status: number, cacheControl: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cacheControl },
  });
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const url = new URL(request.url);
  const q = parseEditorialQuery(url);
  if (!q) return json({ error: 'ids must be 1-48 uuids; lang a 2-letter code' }, 400, 'no-store');
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY)
    return json({ error: 'not configured' }, 503, 'no-store');

  const cacheKey = new Request(
    `${url.origin}${url.pathname}?ids=${q.ids.join(',')}&lang=${q.lang}`,
  );
  const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  const hit = cache ? await cache.match(cacheKey) : undefined;
  if (hit) return hit;

  let upstream: Response;
  try {
    upstream = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/personality_public_editorial`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_ANON_KEY,
        authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ p_ids: q.ids, p_lang: q.lang }),
    });
  } catch {
    return json({ error: 'upstream unreachable' }, 502, 'no-store');
  }
  if (!upstream.ok) return json({ error: `upstream ${upstream.status}` }, 502, 'no-store');

  const rows = await upstream.json().catch(() => null);
  if (!Array.isArray(rows))
    return json({ error: 'upstream returned no rows array' }, 502, 'no-store');

  const res = json(rows, 200, `public, max-age=60, s-maxage=${EDGE_TTL_S}`);
  if (cache) waitUntil(cache.put(cacheKey, res.clone()));
  return res;
};
