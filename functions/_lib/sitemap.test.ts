/**
 * Regression tests for the sitemap row fetcher.
 *
 * The bug these lock down: PostgREST enforces a server-side `db-max-rows` cap
 * (1000 on this project) and truncates SILENTLY — `res.ok` is true, no header
 * marks the result as cut. `fetchRows` used to send `limit=5000` in one shot,
 * so every sitemap stopped at 1000 URLs and the majority of the site was never
 * announced to Google.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchRows, SITEMAP_MAX_URLS, partFilter, partUrls, withEdgeCache } from './sitemap';
import { DirectoryUnavailable } from './directoryVisibility';

const SERVER_MAX_ROWS = 1000; // what PostgREST will actually return per request

/**
 * Fake PostgREST that honours limit/offset but, like the real server, caps any
 * page at SERVER_MAX_ROWS regardless of the requested limit.
 */
function mockPostgrest(totalRows: number) {
  const calls: { limit: number; offset: number; order: string | null }[] = [];
  const fetchMock = vi.fn(async (url: string) => {
    const qs = new URL(url).searchParams;
    const limit = Number(qs.get('limit'));
    // Keyset (`id=gt.N`, ids are 0..total-1 here) or offset paging.
    const gt = qs.getAll('id').find((v) => v.startsWith('gt.'));
    const offset = gt ? Number(gt.slice(3)) + 1 : Number(qs.get('offset') ?? 0);
    calls.push({ limit, offset, order: qs.get('order') });
    const n = Math.max(0, Math.min(Math.min(limit, SERVER_MAX_ROWS), totalRows - offset));
    const rows = Array.from({ length: n }, (_, i) => ({ id: offset + i, slug: `s${offset + i}` }));
    return new Response(JSON.stringify(rows), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

const env = {
  SUPABASE_URL: 'https://x.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'k',
  SUPABASE_ANON_KEY: 'anon',
} as never;

afterEach(() => vi.unstubAllGlobals());

describe('fetchRows pagination', () => {
  it.each(['venues', 'organizations'])('enforces visitor access for %s', async (table) => {
    const service = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'admin' };
    const request = vi.fn(async (_url: string, _options: RequestInit) => new Response('[]'));
    vi.stubGlobal('fetch', request);
    await expect(fetchRows(service as never, table, 'slug')).rejects.toBeInstanceOf(
      DirectoryUnavailable,
    );
    expect(request).not.toHaveBeenCalled();
    await fetchRows({ ...service, SUPABASE_ANON_KEY: 'public' } as never, table, 'slug');
    expect(request.mock.calls[0][1].headers).toMatchObject({
      apikey: 'public',
      Authorization: 'Bearer public',
    });
  });

  it('returns every row when the result set exceeds the server row cap', async () => {
    mockPostgrest(6047); // the measured personalities count that returned 1000
    const rows = await fetchRows(env, 'personalities', 'slug');
    expect(rows).toHaveLength(6047);
  });

  it('never requests a page larger than the server will return', async () => {
    const calls = mockPostgrest(2500);
    await fetchRows(env, 'venues', 'slug');
    expect(calls.every((c) => c.limit <= SERVER_MAX_ROWS)).toBe(true);
  });

  it('asks for public events only, whatever the caller filters', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        return new Response('[]', { status: 200 });
      }),
    );
    await fetchRows(env, 'events', 'slug', 'slug=eq.hidden', 1);
    await fetchRows(env, 'venues', 'slug');
    expect(new URL(urls[0]).searchParams.get('is_public')).toBe('eq.true');
    expect(new URL(urls[1]).searchParams.has('is_public')).toBe(false);
  });

  it('always orders, so pages cannot overlap or skip rows', async () => {
    const calls = mockPostgrest(2500);
    const rows = await fetchRows(env, 'venues', 'slug');
    expect(calls.every((c) => c.order)).toBe(true);
    expect(new Set(rows.map((r) => r.slug)).size).toBe(rows.length);
  });

  it('keeps an order passed in the filter instead of overwriting it with id.asc', async () => {
    const calls = mockPostgrest(3);
    await fetchRows(env, 'events', 'slug', 'city_id=eq.x&order=start_date.asc', 10);
    expect(calls.map((c) => c.order)).toEqual(['start_date.asc']);
  });

  it('stops on a short page rather than looping to the ceiling', async () => {
    const calls = mockPostgrest(1500);
    await fetchRows(env, 'venues', 'slug');
    expect(calls).toHaveLength(2);
  });

  it('probes once more when the total is an exact multiple of the page size', async () => {
    const calls = mockPostgrest(2000);
    const rows = await fetchRows(env, 'venues', 'slug');
    expect(rows).toHaveLength(2000);
    expect(calls).toHaveLength(3); // 1000, 1000, then an empty page ends it
  });

  it('honours a caller-supplied cap without crying wolf', async () => {
    // sitemap-landings.xml caps major cities at 200 on purpose. That is a
    // deliberate bound, not the truncation bug — it must not raise a warning
    // on every single request, or the real warning below becomes invisible.
    mockPostgrest(10_000);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const rows = await fetchRows(env, 'cities', 'slug', '', 200);
    expect(rows).toHaveLength(200);
    expect(warn).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('deliberate bound'));
    warn.mockRestore();
    log.mockRestore();
  });

  it('warns loudly when a type outgrows the global sitemap ceiling', async () => {
    mockPostgrest(SITEMAP_MAX_URLS + 1000);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rows = await fetchRows(env, 'venues', 'slug');
    expect(rows).toHaveLength(SITEMAP_MAX_URLS);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('TRUNCATED'));
    warn.mockRestore();
  });

  it('retains the pre-existing non-directory partial-result warning', async () => {
    let n = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        if (n++ === 0) {
          return new Response(JSON.stringify(Array.from({ length: 1000 }, (_, i) => ({ id: i }))), {
            status: 200,
          });
        }
        return new Response('boom', { status: 500 });
      }),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rows = await fetchRows(env, 'personalities', 'slug');
    expect(rows).toHaveLength(1000);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('failed: 500'));
    warn.mockRestore();
  });

  it('keeps the ceiling at or under Google per-sitemap limit', () => {
    expect(SITEMAP_MAX_URLS).toBeLessThanOrEqual(50_000);
  });

  it('preserves caller filters on every page', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        const gt = new URL(url).searchParams.getAll('id').find((v) => v.startsWith('gt.'));
        const off = gt ? Number(gt.slice(3)) + 1 : 0;
        const n = off === 0 ? 1000 : 5;
        return new Response(
          JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: off + i }))),
          { status: 200 },
        );
      }),
    );
    await fetchRows(env, 'venues', 'slug', 'safety_gated=eq.false&seo_indexable=eq.true');
    expect(urls).toHaveLength(2);
    for (const u of urls) {
      expect(u).toContain('safety_gated=eq.false');
      expect(u).toContain('seo_indexable=eq.true');
    }
  });

  it('pages by keyset on id, never by OFFSET, when it owns the order', async () => {
    // OFFSET re-scans every earlier row: page 40 of the marketplace sitemap
    // took 9.7 s against the 8 s statement timeout (2026-11-22).
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        const gt = new URL(url).searchParams.getAll('id').find((v) => v.startsWith('gt.'));
        const start = gt ? Number(gt.slice(3)) + 1 : 0;
        const n = Math.max(0, Math.min(1000, 2500 - start));
        return new Response(
          JSON.stringify(
            Array.from({ length: n }, (_, i) => ({ id: start + i, slug: `s${start + i}` })),
          ),
          { status: 200 },
        );
      }),
    );
    const rows = await fetchRows(env, 'venues', 'slug');
    expect(rows).toHaveLength(2500);
    expect(urls.some((u) => new URL(u).searchParams.has('offset'))).toBe(false);
    expect(new URL(urls[1]).searchParams.getAll('id')).toEqual(['gt.999']);
    // id is added to the select so the cursor exists.
    expect(new URL(urls[0]).searchParams.get('select')).toBe('slug,id');
  });

  it('keeps offset paging when the caller supplies its own order', async () => {
    const calls = mockPostgrest(3);
    await fetchRows(env, 'events', 'slug', 'order=start_date.asc', 10);
    expect(calls[0].offset).toBe(0);
  });
});

describe('sitemap parts', () => {
  const req = (q: string) => new Request(`https://queer.guide/sitemap-venues.xml${q}`);
  it('serves the whole list with no part', () => {
    expect(partFilter(req(''))).toBe('');
  });
  it('bounds a part by the next hex digit, and leaves the last one open', () => {
    expect(partFilter(req('?part=0'))).toBe(
      '&id=gte.00000000-0000-0000-0000-000000000000&id=lt.10000000-0000-0000-0000-000000000000',
    );
    expect(partFilter(req('?part=9'))).toContain('&id=lt.a0000000-');
    expect(partFilter(req('?part=f'))).toBe('&id=gte.f0000000-0000-0000-0000-000000000000');
  });
  it('rejects anything that is not one hex digit', () => {
    for (const q of ['?part=g', '?part=10', '?part=', '?part=A']) {
      expect(partFilter(req(q)), q).toBeNull();
    }
  });
  it('lists all 16 parts for the index', () => {
    const urls = partUrls('/sitemap-venues.xml');
    expect(urls).toHaveLength(16);
    expect(urls[10]).toBe('https://queer.guide/sitemap-venues.xml?part=a');
  });
});

describe('withEdgeCache', () => {
  function ctx(cache: Map<string, Response>) {
    vi.stubGlobal('caches', {
      default: {
        match: async (r: Request) => cache.get(r.url)?.clone(),
        put: async (r: Request, res: Response) => void cache.set(r.url, res),
      },
    });
    const pending: Promise<unknown>[] = [];
    return {
      pending,
      c: {
        request: new Request('https://queer.guide/sitemap-venues.xml?part=1'),
        waitUntil: (p: Promise<unknown>) => pending.push(p),
      } as never,
    };
  }

  it('serves the second request from cache without re-running the handler', async () => {
    const store = new Map<string, Response>();
    const handler = vi.fn(async () => new Response('<urlset/>', { status: 200 }));
    const wrapped = withEdgeCache(handler);
    const a = ctx(store);
    await wrapped(a.c);
    await Promise.all(a.pending);
    const b = ctx(store);
    expect(await (await wrapped(b.c)).text()).toBe('<urlset/>');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('isolates versioned sitemaps from stale entries while retaining cache hits', async () => {
    const store = new Map<string, Response>([
      ['https://queer.guide/sitemap-venues.xml?part=1', new Response('stale')],
    ]);
    const handler = vi.fn(async () => new Response('new tool pages'));
    const wrapped = withEdgeCache(handler, 'new-tools');
    const first = ctx(store);
    expect(await (await wrapped(first.c)).text()).toBe('new tool pages');
    await Promise.all(first.pending);
    const second = ctx(store);
    expect(await (await wrapped(second.c)).text()).toBe('new tool pages');
    expect(handler).toHaveBeenCalledTimes(1);
    expect([...store.keys()]).toContain(
      'https://queer.guide/sitemap-venues.xml?part=1&__sitemap_version=new-tools',
    );
  });

  it('a publication version bypasses stale entries and preserves part filters', async () => {
    const store = new Map<string, Response>();
    store.set('https://queer.guide/sitemap-venues.xml?part=1', new Response('stale'));
    const handler = vi.fn(async () => new Response('current'));
    const wrapped = withEdgeCache(handler, 'public-profiles-v1');
    const a = ctx(store);
    expect(await (await wrapped(a.c)).text()).toBe('current');
    await Promise.all(a.pending);
    const key = [...store.keys()].find((key) => key.includes('__sitemap_version'))!;
    expect(new URL(key).searchParams.get('part')).toBe('1');
    expect(new URL(key).searchParams.get('__sitemap_version')).toBe('public-profiles-v1');
    const b = ctx(store);
    expect(await (await wrapped(b.c)).text()).toBe('current');
    expect(handler).toHaveBeenCalledTimes(1);
    expect(await (await withEdgeCache(handler, 'public-profiles-v2')(ctx(store).c)).text()).toBe(
      'current',
    );
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('never caches an error', async () => {
    const store = new Map<string, Response>();
    const wrapped = withEdgeCache(async () => new Response('boom', { status: 500 }));
    const a = ctx(store);
    await wrapped(a.c);
    await Promise.all(a.pending);
    expect(store.size).toBe(0);
  });
});
