import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildPublicHubLinksHtml } from './publicHubLinks';

afterEach(() => vi.unstubAllGlobals());

function setup(status = 200, rows: unknown[] = [{ slug: 'berlin', name: 'Berlin' }]) {
  const entries = new Map<string, Response>();
  const pending: Promise<unknown>[] = [];
  const cacheRequests: Request[] = [];
  const fetcher = vi.fn(async () => new Response(JSON.stringify(rows), { status }));
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('caches', {
    default: {
      match: async (request: Request) => {
        cacheRequests.push(request);
        return entries.get(request.url)?.clone();
      },
      put: async (request: Request, response: Response) => {
        entries.set(request.url, response);
      },
    },
  });
  const context = (agent: string, query = '') => ({
    request: new Request(`https://queer.guide/cities${query}`, {
      headers: {
        'User-Agent': agent,
        Cookie: 'private-session=ignored',
        Authorization: 'Bearer private-session',
      },
    }),
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'test',
      SUPABASE_ANON_KEY: 'anon',
      ASSETS: { fetch: globalThis.fetch },
    },
    waitUntil: (promise: Promise<unknown>) => {
      pending.push(promise);
    },
  });
  return { entries, pending, fetcher, context, cacheRequests };
}

describe('public hub discovery cache', () => {
  it('rechecks the directory hub rather than serving earlier eligible links', async () => {
    const { context, fetcher, entries } = setup();
    fetcher.mockResolvedValueOnce(Response.json([{ slug: 'eligible', name: 'Eligible' }]));
    expect(await buildPublicHubLinksHtml(context('crawler'), '/venues', 'build-a')).toContain(
      '/venues/eligible',
    );
    fetcher.mockResolvedValueOnce(Response.json([]));
    expect(await buildPublicHubLinksHtml(context('browser'), '/venues', 'build-a')).toBe('');
    expect(entries.size).toBe(0);
  });

  it('shares public links across Bing, browsers and unidentified crawlers without forwarding cookies', async () => {
    const { context, pending, fetcher, entries, cacheRequests } = setup();
    const bing = await buildPublicHubLinksHtml(context('bingbot'), '/cities', 'build-a');
    await Promise.all(pending);
    const browser = await buildPublicHubLinksHtml(
      context('Mozilla/5.0', '?tracking=ignored'),
      '/cities',
      'build-a',
    );
    const unknown = await buildPublicHubLinksHtml(context('unidentified'), '/cities', 'build-a');
    expect(bing).toContain('href="/city/berlin"');
    expect(browser).toBe(bing);
    expect(unknown).toBe(bing);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect([...entries.keys()][0]).not.toContain('tracking');
    for (const request of cacheRequests) {
      expect(request.headers.get('Cookie')).toBeNull();
      expect(request.headers.get('Authorization')).toBeNull();
    }
    const stored = [...entries.values()][0];
    expect(stored.headers.get('Cache-Control')).toContain('max-age=300');
    expect(stored.headers.get('X-Robots-Tag')).toContain('noindex');
  });

  it('invalidates cached fragments on a new deployment', async () => {
    const { context, pending, fetcher } = setup();
    await buildPublicHubLinksHtml(context('bingbot'), '/cities', 'build-a');
    await Promise.all(pending);
    await buildPublicHubLinksHtml(context('Mozilla/5.0'), '/cities', 'build-b');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('does not cache empty or failed database responses', async () => {
    const { context, entries, fetcher } = setup(500, []);
    expect(await buildPublicHubLinksHtml(context('bingbot'), '/cities', 'build-a')).toBe('');
    expect(await buildPublicHubLinksHtml(context('Mozilla/5.0'), '/cities', 'build-a')).toBe('');
    expect(entries.size).toBe(0);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('avoids cache and database work for routes without hub listings', async () => {
    const { context, fetcher, entries } = setup();
    expect(await buildPublicHubLinksHtml(context('Mozilla/5.0'), '/about', 'build-a')).toBe('');
    expect(fetcher).not.toHaveBeenCalled();
    expect(entries.size).toBe(0);
  });

  it('keeps public discovery available when Cache API fails', async () => {
    const { context } = setup();
    vi.stubGlobal('caches', {
      default: {
        match: async () => {
          throw new Error('cache unavailable');
        },
      },
    });
    expect(await buildPublicHubLinksHtml(context('Mozilla/5.0'), '/cities', 'build-a')).toContain(
      '/city/berlin',
    );
  });
});
