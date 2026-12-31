/**
 * Entity emails are backend-only (migration 99991798713605): anon and authenticated
 * may read every column of venues / organizations / hotels EXCEPT `email` (and
 * venues.email_lower). PostgREST answers `select=*` on those tables with 42501, so
 * this fetch wrapper rewrites the request before it leaves the browser:
 *
 *   - a top-level `*` becomes the list of columns the caller may read
 *     (`readable_columns(table)`, fetched once per table and cached), and
 *   - a top-level `email` / `email_lower` token is dropped.
 *
 * Every caller of the shared client goes through here — detail pages, list hooks, the
 * generic CMS, exports — so none of them has to know which columns are private.
 * Embedded resources (`venues!venue_id(...)` inside another table's select) are not
 * rewritten; name their columns explicitly and leave email out.
 *
 * Staff read an address through `admin_entity_email(table, id)`.
 */

export const PRIVATE_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  venues: ['email', 'email_lower'],
  organizations: ['email'],
  hotels: ['email'],
};

const TABLE_PATH = /\/rest\/v1\/(venues|organizations|hotels)$/;

/** Split a PostgREST select on top-level commas (commas inside embeds stay put). */
function topLevelTokens(select: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < select.length; i++) {
    const ch = select[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(select.slice(start, i));
      start = i + 1;
    }
  }
  out.push(select.slice(start));
  return out.map((t) => t.trim()).filter(Boolean);
}

/** True when the select would touch a private column of `table`. */
export function selectNeedsRewrite(table: string, select: string): boolean {
  const priv = PRIVATE_COLUMNS[table];
  if (!priv) return false;
  return topLevelTokens(select).some((t) => t === '*' || priv.includes(t));
}

/** Replace a top-level `*` with `readable`, and drop top-level private columns. */
export function rewriteSelect(table: string, select: string, readable: readonly string[]): string {
  const priv = PRIVATE_COLUMNS[table] ?? [];
  const out: string[] = [];
  for (const token of topLevelTokens(select)) {
    if (token === '*') out.push(...readable.filter((c) => !priv.includes(c)));
    else if (!priv.includes(token)) out.push(token);
  }
  return [...new Set(out)].join(',');
}

/**
 * An embedded count of a private table (`venues(count)`, `org:organizations!fk(count)`)
 * also fails: PostgREST counts it over the whole embedded row, and aggregates such as
 * `id.count()` are disabled. Embed the ids instead and count them in the response.
 * Returns the rewritten select and the response keys that now hold id lists.
 */
const COUNT_EMBED = /(^|[,(]\s*)(?:([A-Za-z_][\w]*):)?(venues|organizations|hotels)(![\w]+)?\(\s*count\s*\)/g;
export function rewriteCountEmbeds(select: string): { select: string; keys: string[] } {
  const keys: string[] = [];
  const out = select.replace(COUNT_EMBED, (_m, pre: string, alias: string | undefined, table: string, hint = '') => {
    keys.push(alias ?? table);
    return `${pre}${alias ? `${alias}:` : ''}${table}${hint}(id)`;
  });
  return { select: out, keys };
}

/** Turn each id list under `keys` back into PostgREST's `[{ count }]` shape. */
export function restoreCounts(data: unknown, keys: readonly string[]): unknown {
  if (Array.isArray(data)) return data.map((d) => restoreCounts(d, keys));
  if (!data || typeof data !== 'object') return data;
  const obj = data as Record<string, unknown>;
  for (const [k, v] of Object.entries(obj)) {
    if (keys.includes(k) && Array.isArray(v) && v.every((x) => x && typeof x === 'object' && Object.keys(x).length === 1 && 'id' in x))
      obj[k] = [{ count: v.length }];
    else if (v && typeof v === 'object') obj[k] = restoreCounts(v, keys);
  }
  return obj;
}

type FetchFn = typeof fetch;

export function createPrivateColumnFetch(baseFetch: FetchFn = (...args) => fetch(...args)): FetchFn {
  const cache = new Map<string, Promise<string[]>>();

  const readableColumns = (url: URL, table: string, headers: Headers): Promise<string[]> => {
    const hit = cache.get(table);
    if (hit) return hit;
    const rpcHeaders = new Headers({ 'Content-Type': 'application/json' });
    for (const name of ['apikey', 'authorization']) {
      const value = headers.get(name);
      if (value) rpcHeaders.set(name, value);
    }
    const pending = baseFetch(`${url.origin}/rest/v1/rpc/readable_columns`, {
      method: 'POST',
      headers: rpcHeaders,
      body: JSON.stringify({ p_table: table }),
    }).then(async (res) => {
      if (!res.ok) throw new Error(`readable_columns(${table}) → HTTP ${res.status}`);
      const cols = (await res.json()) as unknown;
      if (!Array.isArray(cols) || cols.length === 0) throw new Error(`readable_columns(${table}) empty`);
      return cols as string[];
    });
    cache.set(table, pending);
    pending.catch(() => cache.delete(table));
    return pending;
  };

  return async (input, init) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : null;
    if (!href) return baseFetch(input, init);
    const url = new URL(href);
    if (!url.pathname.includes('/rest/v1/')) return baseFetch(input, init);
    const table = url.pathname.match(TABLE_PATH)?.[1];
    let select = url.searchParams.get('select');
    if (select == null) return baseFetch(input, init);
    let changed = false;

    const counts = rewriteCountEmbeds(select);
    if (counts.keys.length) {
      select = counts.select;
      changed = true;
    }
    if (table && selectNeedsRewrite(table, select)) {
      try {
        select = rewriteSelect(table, select, await readableColumns(url, table, new Headers(init?.headers)));
        changed = true;
      } catch {
        // Before the migration (or if the RPC is unreachable) the request as written is
        // still the best attempt; it fails loudly rather than silently losing columns.
      }
    }
    if (!changed) return baseFetch(input, init);
    url.searchParams.set('select', select);
    const res = await baseFetch(url.href, init);
    if (!counts.keys.length || !res.ok || !(res.headers.get('content-type') ?? '').includes('json'))
      return res;
    const text = await res.text();
    if (!text) return new Response(text, { status: res.status, statusText: res.statusText, headers: res.headers });
    const body = JSON.stringify(restoreCounts(JSON.parse(text), counts.keys));
    const headers = new Headers(res.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    return new Response(body, { status: res.status, statusText: res.statusText, headers });
  };
}
