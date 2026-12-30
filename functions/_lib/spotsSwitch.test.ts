/**
 * The spots URL switch (functions/_lib/spots.ts) and the organisation slug redirects it leans
 * on. Off must be today's behaviour exactly; on must move every old detail URL to /spots.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveDetailRoute, resolveSlugRedirect } from './detail';
import { spotsCanonical, spotsRedirect } from './spots';

type Row = Record<string, unknown>;
const OFF = {
  SUPABASE_URL: 'https://x.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'k',
  SUPABASE_ANON_KEY: 'anon',
} as never;
const ON = { ...(OFF as object), SPOTS_CANONICAL: '1' } as never;

function mockDb(tables: Record<string, Row[]>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = new URL(url);
      if (u.pathname.includes('/rpc/')) return new Response('false', { status: 200 });
      const table = u.pathname.split('/').pop() as string;
      let rows = tables[table] ?? [];
      for (const key of ['slug', 'old_slug', 'id']) {
        const want = u.searchParams.get(key)?.replace(/^eq\./, '');
        if (want) rows = rows.filter((r) => r[key] === want);
      }
      return new Response(JSON.stringify(rows), { status: 200 });
    }),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('spotsRedirect', () => {
  it('does nothing while the switch is off (unset or not "1")', () => {
    expect(spotsCanonical(OFF)).toBe(false);
    expect(spotsCanonical({ SPOTS_CANONICAL: 'true' })).toBe(false);
    expect(spotsRedirect(OFF, '/venues/berghain', 'en', '')).toBeNull();
    expect(spotsRedirect(OFF, '/organizations/acme', 'en', '')).toBeNull();
  });

  it('moves both old detail trees to /spots when on, keeping locale and query', () => {
    expect(spotsRedirect(ON, '/venues/berghain', 'en', '')).toBe('/spots/berghain');
    expect(spotsRedirect(ON, '/organizations/acme', 'en', '?x=1')).toBe('/spots/acme?x=1');
    expect(spotsRedirect(ON, '/venues/berghain', 'de', '')).toBe('/de/spots/berghain');
  });

  it('leaves the lists, nested routes and /venues sub-pages alone', () => {
    for (const p of [
      '/venues',
      '/organizations',
      '/venues/guides',
      '/venues/leaderboard',
      '/venues/passport',
      '/venues/guides/x',
      '/spots/berghain',
    ]) {
      expect(spotsRedirect(ON, p, 'en', ''), p).toBeNull();
    }
  });
});

describe('organisation slug redirects at the edge', () => {
  const tables = {
    venues: [{ id: 'v1', slug: 'trumps' }],
    venue_slug_redirects: [{ old_slug: 'trumps-location-8928', venue_id: 'v1' }],
    organizations: [{ id: 'o1', slug: 'acme-org' }],
    org_slug_redirects: [{ old_slug: 'acme', organization_id: 'o1' }],
  };

  it('301s a folded shadow org to its venue (was a hard 404 on prod)', async () => {
    mockDb(tables);
    await expect(resolveSlugRedirect(OFF, '/organizations/trumps-location-8928')).resolves.toBe(
      '/venues/trumps',
    );
  });

  it('301s a renamed org (the P3 collision rename) to its new slug', async () => {
    mockDb(tables);
    await expect(resolveSlugRedirect(OFF, '/organizations/acme')).resolves.toBe(
      '/organizations/acme-org',
    );
  });

  it('answers /spots/<old> with a /spots path', async () => {
    mockDb(tables);
    await expect(resolveSlugRedirect(OFF, '/spots/trumps-location-8928')).resolves.toBe(
      '/spots/trumps',
    );
    await expect(resolveSlugRedirect(OFF, '/spots/acme')).resolves.toBe('/spots/acme-org');
  });

  it('still returns null for an unknown slug, so the caller 404s', async () => {
    mockDb(tables);
    await expect(resolveSlugRedirect(OFF, '/organizations/nope')).resolves.toBeNull();
  });
});

describe('/spots/:slug canonical', () => {
  const venues = [
    { name: 'Berghain', slug: 'berghain', description: 'A club.', safety_gated: false },
  ];

  it('declares /venues canonical while the switch is off', async () => {
    mockDb({ venues });
    expect((await resolveDetailRoute(OFF, '/spots/berghain'))?.canonicalPath).toBe(
      '/venues/berghain',
    );
  });

  it('is its own canonical when the switch is on', async () => {
    mockDb({ venues });
    const r = await resolveDetailRoute(ON, '/spots/berghain');
    expect(r).not.toBeNull();
    expect(r?.canonicalPath).toBeUndefined();
  });
});

describe('spots redirects through middleware', () => {
  it('keeps a renamed organization distinct from the venue that owns its old slug', async () => {
    mockDb({
      venues: [{ id: 'v1', slug: 'acme' }],
      organizations: [{ id: 'o1', slug: 'acme-org' }],
      org_slug_redirects: [{ old_slug: 'acme', organization_id: 'o1' }],
    });
    const { onRequest } = await import('../_middleware');
    const response = await onRequest({
      request: new Request('https://queer.guide/de/organizations/acme?ref=old'),
      env: ON,
      next: vi.fn(),
      waitUntil: vi.fn(),
    } as unknown as Parameters<typeof onRequest>[0]);
    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe('/de/spots/acme-org?ref=old');
  });
});

describe('sitemap caches across the spots switch', () => {
  it('never reuses the other switch state for the index or spots sitemap', async () => {
    const cache = new Map<string, Response>();
    vi.stubGlobal('caches', {
      default: {
        match: async (request: Request) => cache.get(request.url)?.clone(),
        put: async (request: Request, response: Response) => {
          cache.set(request.url, response);
        },
      },
    });
    mockDb({});
    const { onRequest: index } = await import('../sitemap.xml');
    const { onRequest: spots } = await import('../sitemap-spots.xml');
    const run = async (handler: unknown, path: string, env: unknown) => {
      const pending: Promise<unknown>[] = [];
      const response = await (handler as (ctx: unknown) => Promise<Response>)({
        request: new Request(`https://queer.guide/${path}`),
        env,
        waitUntil: (promise: Promise<unknown>) => pending.push(promise),
      });
      await Promise.all(pending);
      return response;
    };
    expect(await (await run(index, 'sitemap.xml', OFF)).text()).toContain('sitemap-venues.xml');
    const enabledIndex = await (await run(index, 'sitemap.xml', ON)).text();
    expect(enabledIndex).toContain('sitemap-spots.xml');
    expect(enabledIndex).not.toContain('sitemap-venues.xml');
    expect((await run(spots, 'sitemap-spots.xml', ON)).status).toBe(200);
    expect((await run(spots, 'sitemap-spots.xml', OFF)).status).toBe(404);
  });
});
