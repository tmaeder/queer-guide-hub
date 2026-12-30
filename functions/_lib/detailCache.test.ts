import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DetailResult } from './detail';
import { cachedDetailRoute, detailCacheKey, DETAIL_CACHE_TTL_SECONDS } from './detailCache';

afterEach(() => vi.unstubAllGlobals());

const DETAIL: DetailResult = {
  meta: { title: 'Berlin', description: 'Queer Berlin' },
  body: '<article><h1>Berlin</h1></article>',
  jsonLd: '<script type="application/ld+json">{}</script>',
  indexable: true,
  preloads: ['<link rel="preload" as="image" href="/x.jpg">'],
};

function setup() {
  const entries = new Map<string, Response>();
  const pending: Promise<unknown>[] = [];
  const keys: Request[] = [];
  vi.stubGlobal('caches', {
    default: {
      match: async (request: Request) => {
        keys.push(request);
        return entries.get(request.url)?.clone();
      },
      put: async (request: Request, response: Response) => {
        keys.push(request);
        entries.set(request.url, response);
      },
    },
  });
  const context = (path = '/news/berlin') => ({
    request: new Request(`https://queer.guide${path}?utm_source=x`, {
      headers: { Cookie: 'sb-access-token=secret', Authorization: 'Bearer secret' },
    }),
    waitUntil: (promise: Promise<unknown>) => {
      pending.push(promise);
    },
  });
  return { entries, pending, keys, context };
}

describe('detail route edge cache', () => {
  it.each([
    '/venues/sample',
    '/organizations/sample',
    '/spots/sample',
    '/city/berlin',
    '/villages/sample',
    '/tags/sample',
  ])('does not serve stale directory data for %s', async (path) => {
    const { context, entries } = setup();
    entries.set(detailCacheKey('https://queer.guide', path, null, 'a').url, Response.json(DETAIL));
    const load = vi.fn(async () => null);
    expect(await cachedDetailRoute(context(path), path, null, 'a', load)).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
  });
  it('never caches an event-only location response', async () => {
    const { context, entries, pending } = setup();
    const load = vi.fn(async () => ({ ...DETAIL, liveDirectoryPlace: true }));
    await cachedDetailRoute(context('/events/sample'), '/events/sample', null, 'a', load);
    await Promise.all(pending);
    expect(entries.size).toBe(0);
  });

  it('computes a detail once and serves the stored copy afterwards', async () => {
    const { context, pending, entries } = setup();
    const load = vi.fn(async () => DETAIL);
    const first = await cachedDetailRoute(context(), '/news/berlin', null, 'build-a', load);
    await Promise.all(pending);
    const second = await cachedDetailRoute(context(), '/news/berlin', null, 'build-a', load);
    expect(first).toEqual(DETAIL);
    expect(second).toEqual(DETAIL);
    expect(load).toHaveBeenCalledTimes(1);
    const stored = [...entries.values()][0];
    expect(stored.headers.get('Cache-Control')).toBe(`public, max-age=${DETAIL_CACHE_TTL_SECONDS}`);
  });

  it('never forwards the visitor cookies or query string into the cache key', async () => {
    const { context, pending, keys } = setup();
    await cachedDetailRoute(context(), '/news/berlin', 'de', 'build-a', async () => DETAIL);
    await Promise.all(pending);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(key.headers.get('Cookie')).toBeNull();
      expect(key.headers.get('Authorization')).toBeNull();
      expect(key.url).not.toContain('utm_source');
    }
  });

  it('keys by path, locale and deployment', () => {
    const base = detailCacheKey('https://queer.guide', '/news/berlin', null, 'a').url;
    expect(detailCacheKey('https://queer.guide', '/news/berlin', 'en', 'a').url).toBe(base);
    expect(detailCacheKey('https://queer.guide', '/news/berlin', 'de', 'a').url).not.toBe(base);
    expect(detailCacheKey('https://queer.guide', '/news/berlin', null, 'b').url).not.toBe(base);
    expect(detailCacheKey('https://queer.guide', '/news/hamburg', null, 'a').url).not.toBe(base);
  });

  it('starts clean after a deploy', async () => {
    const { context, pending } = setup();
    const load = vi.fn(async () => DETAIL);
    await cachedDetailRoute(context(), '/news/berlin', null, 'build-a', load);
    await Promise.all(pending);
    await cachedDetailRoute(context(), '/news/berlin', null, 'build-b', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not cache a missing row, which may also be a failed Supabase call', async () => {
    const { context, pending, entries } = setup();
    const load = vi.fn(async () => null);
    expect(await cachedDetailRoute(context(), '/news/nowhere', null, 'a', load)).toBeNull();
    await Promise.all(pending);
    expect(await cachedDetailRoute(context(), '/news/nowhere', null, 'a', load)).toBeNull();
    expect(entries.size).toBe(0);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('treats an unreadable entry or an unavailable cache as a miss', async () => {
    const { context, entries } = setup();
    entries.set(
      detailCacheKey('https://queer.guide', '/news/berlin', null, 'a').url,
      new Response('not json'),
    );
    const load = vi.fn(async () => DETAIL);
    expect(await cachedDetailRoute(context(), '/news/berlin', null, 'a', load)).toEqual(DETAIL);
    expect(load).toHaveBeenCalledTimes(1);

    vi.stubGlobal('caches', {
      default: {
        match: async () => {
          throw new Error('cache down');
        },
        put: async () => {
          throw new Error('cache down');
        },
      },
    });
    expect(await cachedDetailRoute(context(), '/news/berlin', null, 'a', load)).toEqual(DETAIL);

    vi.stubGlobal('caches', undefined);
    expect(await cachedDetailRoute(context(), '/news/berlin', null, 'a', load)).toEqual(DETAIL);
  });
});
