/**
 * Shared helpers for the dynamic sitemap functions.
 * Pulls slugs from Supabase via PostgREST. Public venue and organization
 * reads always use the anon key to apply native directory RLS before paging.
 * Other tables retain the existing service-role preference and still require
 * explicit public/safety predicates (`events.is_public` is added centrally).
 * Existing explicit filters for directory rows remain defense in depth.
 */
import { SITE_ORIGIN } from './routeMeta';
import {
  DirectoryUnavailable,
  directoryUnavailableResponse,
  isDirectoryTable,
} from './directoryVisibility';
import { trimTrailingSlashes } from '../../src/lib/trimTrailingSlashes';

export type Env = {
  INDEXNOW_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  REDIRECT_RELAY_SECRET?: string;
  ASSETS: { fetch: typeof fetch };
  /** NOT set on this project's deployments. Cloudflare injects it into its own
   *  Pages builds; we direct-upload from GitHub Actions and declare no such
   *  project variable, so assume it is undefined at runtime. Kept only as the
   *  last fallback for the SPA-shell subrequest key, which now comes from
   *  /build-id.txt — see getBuildKey() in _middleware.ts. Do not add a new
   *  reader of this without first proving it is populated. */
  CF_PAGES_COMMIT_SHA?: string;
  /** The spots URL switch, off unless '1'. See functions/_lib/spots.ts. */
  SPOTS_CANONICAL?: string;
};

export type SitemapEntry = {
  loc: string;
  lastmod?: string;
  changefreq?: 'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'never';
  priority?: number;
};

const xmlEscape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export function urlsetXml(entries: SitemapEntry[]): string {
  const body = entries
    .map((e) => {
      const parts = [`<loc>${xmlEscape(e.loc)}</loc>`];
      if (e.lastmod) parts.push(`<lastmod>${e.lastmod}</lastmod>`);
      if (e.changefreq) parts.push(`<changefreq>${e.changefreq}</changefreq>`);
      if (e.priority !== undefined) parts.push(`<priority>${e.priority.toFixed(1)}</priority>`);
      return `  <url>${parts.join('')}</url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export function indexXml(sitemaps: { loc: string; lastmod?: string }[]): string {
  const body = sitemaps
    .map((s) => {
      const parts = [`<loc>${xmlEscape(s.loc)}</loc>`];
      if (s.lastmod) parts.push(`<lastmod>${s.lastmod}</lastmod>`);
      return `  <sitemap>${parts.join('')}</sitemap>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>\n`;
}

export function xmlResponse(xml: string, maxAgeSeconds = 3600): Response {
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': `public, max-age=${maxAgeSeconds}, s-maxage=${maxAgeSeconds}`,
    },
  });
}

type Row = Record<string, unknown>;

/**
 * PostgREST's server-side `db-max-rows` setting on this project. Asking for
 * more than this in a single request does NOT error and does NOT set any
 * "truncated" header — `res.ok` is true and a short array comes back. Passing
 * `limit=5000` therefore returned at most 1000 rows, and every sitemap was
 * silently capped at 1000 URLs while tens of thousands of pages went
 * unannounced to Google (measured 2026-08-02: sitemap-personalities.xml held
 * exactly 1000 <loc> entries — "exactly 1000" is the tell).
 *
 * Keep this in sync with the server's db-max-rows. If the server value is ever
 * LOWERED below this, pagination still terminates correctly (a short page ends
 * the loop) but would stop early — the ceiling warning below is what makes
 * that visible instead of silent.
 */
const PAGE_SIZE = 1000;

/**
 * Google's per-sitemap limit is 50,000 URLs / 50 MB uncompressed. We refuse to
 * page past it: a sitemap over the limit is rejected wholesale by Search
 * Console, so silently building one is worse than stopping short and saying so.
 * When a type approaches this, split it into a sitemap index (see sitemap.xml).
 */
export const SITEMAP_MAX_URLS = 50_000;

/**
 * Fetch every row matching `filter`, paging past PostgREST's db-max-rows cap.
 *
 * `order` is load-bearing, not cosmetic: PostgreSQL gives no row-order
 * guarantee across separate LIMIT/OFFSET queries, so paging an unordered
 * relation can repeat and skip rows. Every table read here has an `id`.
 *
 * Venue/organization reads use native anon RLS and reject partial results.
 * All existing explicit visibility/safety filters remain mandatory.
 */
export async function fetchRows(
  env: Env,
  table: string,
  select: string,
  filter = '',
  maxRows = SITEMAP_MAX_URLS,
  order = 'id.asc',
  strict = false,
): Promise<Row[]> {
  const directory = isDirectoryTable(table);
  return fetchRowsInternal(
    env,
    table,
    select,
    filter,
    maxRows,
    order,
    directory || strict,
    directory,
  );
}

/** Internal merge-chain lookup only: final public target still uses anon RLS.
 * A hidden/retired donor can point at a legitimate public survivor; do not
 * return any other fields from a service-role read of that donor.
 */
export async function fetchDirectoryMergePointer(
  env: Env,
  table: 'venues' | 'organizations',
  canonicalId: string,
): Promise<Row[]> {
  return fetchRowsInternal(
    env,
    table,
    'duplicate_of_id',
    `id=eq.${canonicalId}`,
    1,
    'id.asc',
    true,
    false,
  );
}

async function fetchRowsInternal(
  env: Env,
  table: string,
  select: string,
  filter: string,
  maxRows: number,
  order: string,
  strict: boolean,
  directory: boolean,
): Promise<Row[]> {
  const key = directory
    ? env.SUPABASE_ANON_KEY
    : (env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_ANON_KEY);
  if (!env.SUPABASE_URL || !key) {
    if (strict) throw new DirectoryUnavailable();
    return [];
  }
  const base = `${trimTrailingSlashes(env.SUPABASE_URL)}/rest/v1/${table}`;
  const rows: Row[] = [];

  // Keyset paging (`id=gt.<last id>`) whenever we own the order. OFFSET made
  // every page re-scan all the rows before it: measured 2026-11-22, page 40 of
  // the marketplace sitemap took 9.7 s against the 8 s statement timeout, and
  // the venue sitemap took 22.7 s end to end. A caller-supplied order (or an
  // RPC) keeps offset paging — keyset needs the sort key to be `id`.
  const keyset = order === 'id.asc' && !/(^|&)order=/.test(filter) && !table.startsWith('rpc/');
  const selectCols = keyset && !/(^|,)id(,|$)/.test(select) ? `${select},id` : select;
  let lastId: unknown = null;

  for (let offset = 0; offset < maxRows; offset += PAGE_SIZE) {
    const pageSize = Math.min(PAGE_SIZE, maxRows - offset);
    const qs = new URLSearchParams({ select: selectCols });
    if (filter) {
      for (const part of filter.split('&')) {
        const [k, v] = part.split('=');
        if (k && v !== undefined) qs.append(k, v);
      }
    }
    // The service role skips RLS, so the CMS switch "Public" is applied here,
    // once, for every sitemap, detail page and landing that reads events.
    if (table === 'events') qs.append('is_public', 'eq.true');
    // An `order=` inside `filter` wins: detail pages pass their sort there
    // (rating, start_date) and `set` used to overwrite it with `id.asc`.
    if (!qs.has('order')) qs.set('order', order);
    qs.set('limit', String(pageSize));
    if (keyset) {
      if (lastId !== null) qs.append('id', `gt.${String(lastId)}`);
    } else {
      qs.set('offset', String(offset));
    }

    let res: Response;
    try {
      res = await fetch(`${base}?${qs.toString()}`, {
        headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
      });
    } catch (error) {
      if (strict) throw new DirectoryUnavailable();
      throw error;
    }
    if (!res.ok) {
      if (strict) throw new DirectoryUnavailable();
      // Partial data beats no data for a sitemap, but never hide the failure.
      console.warn(
        `[sitemap] ${table} page at offset ${offset} failed: ${res.status}; returning ${rows.length} rows`,
      );
      return rows;
    }
    let page: Row[];
    try {
      page = (await res.json()) as Row[];
      if (!Array.isArray(page)) throw new Error('Invalid result');
    } catch (error) {
      if (strict) throw new DirectoryUnavailable();
      throw error;
    }
    rows.push(...page);
    if (keyset && page.length > 0) lastId = page[page.length - 1].id;
    // A short page means we reached the end of the result set.
    if (page.length < pageSize) return rows;
  }

  if (maxRows >= SITEMAP_MAX_URLS) {
    // The global ceiling. Reaching it means this type has outgrown a single
    // sitemap and is now being silently cut — the exact failure this function
    // exists to prevent. Loud on purpose.
    console.warn(
      `[sitemap] ${table} hit the ${maxRows}-row ceiling — output is TRUNCATED. ` +
        `Split this type into a sitemap index (Google's cap is ${SITEMAP_MAX_URLS} URLs / 50 MB per sitemap).`,
    );
  } else {
    // A caller-supplied cap is a deliberate editorial bound (see
    // sitemap-landings.xml). Record it, but don't cry wolf every run — a
    // warning that always fires is a warning nobody reads.
    console.log(
      `[sitemap] ${table} stopped at its caller-supplied ${maxRows}-row cap (deliberate bound).`,
    );
  }
  return rows;
}

export const ORIGIN = SITE_ORIGIN;

/**
 * Edge cache for a sitemap handler (Cache API, per colo, honouring the
 * response's own s-maxage). Pages Function responses are not CDN-cached, so
 * every fetch of /sitemap-venues.xml re-ran ~47 PostgREST pages — 22.7 s,
 * measured 2026-11-22, against a crawler that does not wait that long.
 */
// Structural, not PagesFunction: src/ tests import this module and the app
// tsconfig has no Cloudflare types (the typecheck ratchet caught exactly that).
type SitemapContext = {
  request: Request;
  env: Env;
  waitUntil: (p: Promise<unknown>) => void;
};
type SitemapHandler = (ctx: SitemapContext) => Response | Promise<Response>;

/** Directory verdicts can change between requests; never retain an old
 * positive sitemap or turn a failed partial query into a successful XML list. */
export function withoutDirectoryCache(handler: SitemapHandler): SitemapHandler {
  return async (ctx) => {
    try {
      const response = await handler(ctx);
      response.headers.set('Cache-Control', 'no-store');
      return response;
    } catch (error) {
      if (error instanceof DirectoryUnavailable) return directoryUnavailableResponse();
      throw error;
    }
  };
}

export function withEdgeCache(handler: SitemapHandler, version?: string): SitemapHandler {
  return async (ctx) => {
    const cache = (caches as unknown as { default: Cache }).default;
    const cacheUrl = new URL(ctx.request.url);
    if (version) cacheUrl.searchParams.set('__sitemap_version', version);
    const spotsCanonical = ctx.env?.SPOTS_CANONICAL === '1';
    if (spotsCanonical) cacheUrl.searchParams.set('__spots_canonical', '1');
    const cacheRequest =
      version || spotsCanonical ? new Request(cacheUrl, ctx.request) : ctx.request;
    const hit = await cache.match(cacheRequest);
    if (hit) return hit;
    let res: Response;
    try {
      res = await handler(ctx);
    } catch (error) {
      if (error instanceof DirectoryUnavailable) return directoryUnavailableResponse();
      throw error;
    }
    if (res.status === 200) ctx.waitUntil(cache.put(cacheRequest, res.clone()));
    return res;
  };
}

/**
 * Splitting a big sitemap into 16 children by UUID id range: `?part=0` ..
 * `?part=f`. Ranges, not page numbers, because a range is a stateless filter
 * (keyset paging cannot jump to page N) and a uuid's first hex digit is
 * uniform, so each part is ~1/16 of the table. The bare URL (no `part`) still
 * serves the whole list for anything that already points at it.
 */
const SITEMAP_PARTS = [...'0123456789abcdef'];

/** PostgREST id-range filter for the request's `part`: '' for none, null if invalid. */
export function partFilter(request: Request): string | null {
  const part = new URL(request.url).searchParams.get('part');
  if (part === null) return '';
  const i = SITEMAP_PARTS.indexOf(part);
  if (i < 0) return null;
  const bound = (c: string) => `${c}0000000-0000-0000-0000-000000000000`;
  const next = SITEMAP_PARTS[i + 1];
  return `&id=gte.${bound(part)}${next ? `&id=lt.${bound(next)}` : ''}`;
}

/** The 16 child-sitemap URLs of a split sitemap, for the sitemap index. */
export function partUrls(path: string): string[] {
  return SITEMAP_PARTS.map((p) => `${ORIGIN}${path}?part=${p}`);
}
