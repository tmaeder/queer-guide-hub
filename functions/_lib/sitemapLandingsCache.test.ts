import { describe, it, expect, vi, afterEach } from 'vitest';
import { onRequest } from '../sitemap-landings.xml';
import { resolveLandingRoute } from './landing';

// A failed pride fetch comes back from fetchRows as [], which used to be
// cached for an hour: the live sitemap lost every /pride/ URL until it expired.
const env = {
  SUPABASE_URL: 'https://x.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'k',
  SUPABASE_ANON_KEY: 'anon',
  ASSETS: { fetch: globalThis.fetch },
};

function run(status: number, body: unknown) {
  vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      new URL(url).pathname.endsWith('/venues')
        ? Response.json([])
        : new Response(JSON.stringify(body), { status }),
    ),
  );
  return (onRequest as unknown as (ctx: unknown) => Promise<Response>)({
    request: new Request('https://queer.guide/sitemap-landings.xml'),
    env,
    waitUntil: () => {},
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('sitemap-landings cache lifetime', () => {
  it('caches briefly when the pride fetch fails', async () => {
    const res = await run(500, { message: 'boom' });
    expect(res.headers.get('Cache-Control')).toContain('max-age=60,');
  });

  it('caches for an hour when pride rows come back', async () => {
    const year = new Date().getFullYear();
    const res = await run(200, [
      {
        start_date: `${year}-06-01`,
        country: 'DE',
        id: 'a',
        cities: { slug: 'berlin', seo_indexable: true },
      },
    ]);
    expect(res.headers.get('Cache-Control')).toContain('max-age=3600');
  });
});

describe('identity sitemap eligibility', () => {
  it('lists only identity pages that meet the renderer threshold using safe bounded queries', async () => {
    vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
    const requests: URL[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const url = new URL(input);
        requests.push(url);
        const count = url.searchParams.get('tags') === 'cs.{lesbian}' ? 6 : 5;
        const rows = url.pathname.endsWith('/venues')
          ? Array.from({ length: count }, (_, id) => ({ id, slug: `venue-${id}` }))
          : [];
        return new Response(JSON.stringify(rows));
      }),
    );
    const response = await (onRequest as unknown as (ctx: unknown) => Promise<Response>)({
      request: new Request('https://queer.guide/sitemap-landings.xml'),
      env,
      waitUntil: () => {},
    });
    const xml = await response.text();
    expect(xml).toContain('/spaces/lesbian</loc>');
    expect(xml).not.toContain('/spaces/sober</loc>');
    expect(xml).not.toContain('/spaces/non-binary-friendly</loc>');
    expect(xml).not.toContain('/spaces/bipoc-led</loc>');
    const sober = await resolveLandingRoute(env, '/spaces/sober');
    expect(await sober!.text()).toContain('noindex,nofollow');
    const lesbian = await resolveLandingRoute(env, '/spaces/lesbian');
    expect(await lesbian!.text()).not.toContain('noindex');
    const venueQueries = requests.filter((url) => url.pathname.endsWith('/venues'));
    expect(venueQueries).toHaveLength(7);
    for (const url of venueQueries.slice(0, 5)) {
      expect(url.searchParams.get('safety_gated')).toBe('eq.false');
      expect(url.searchParams.get('limit')).toBe('6');
      expect(url.searchParams.get('order')).toBe('foursquare_rating.desc.nullslast');
    }
  });
});
