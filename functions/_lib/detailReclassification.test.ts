import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveDetailRoute, resolveSlugRedirect } from './detail';
import type { Env } from './sitemap';
import { isIndexable } from './routeMeta';

const env = {
  SUPABASE_URL: 'https://project.example',
  SUPABASE_ANON_KEY: 'test',
} as unknown as Env;

afterEach(() => vi.unstubAllGlobals());

describe('venue reclassification redirects', () => {
  it.each([
    ['organizations', 'sample-pride'],
    ['festivals', 'renamed-pride'],
  ])('redirects an archived venue to /%s', async (target_kind, target_slug) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const request = new URL(input);
        if (request.pathname.endsWith('/venue_reclassification_redirects')) {
          expect(request.searchParams.get('old_slug')).toBe('eq.sample-pride');
          return Response.json([{ target_kind, target_slug }]);
        }
        if (request.pathname.endsWith('/organizations') && target_kind === 'organizations') {
          return Response.json([{ slug: target_slug }]);
        }
        return Response.json([]);
      }),
    );
    expect(await resolveSlugRedirect(env, '/venues/sample-pride')).toBe(
      `/${target_kind}/${target_slug}`,
    );
  });

  it('rejects unexpected redirect namespaces', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) =>
        String(input).includes('/venue_reclassification_redirects')
          ? Response.json([{ target_kind: 'https://example.org', target_slug: 'sample' }])
          : Response.json([]),
      ),
    );
    expect(await resolveSlugRedirect(env, '/venues/sample-pride')).toBeNull();
  });

  it('redirects a memorial moved to the landmark type to /place', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) =>
        String(input).includes('/venue_reclassification_redirects')
          ? Response.json([{ target_kind: 'place', target_slug: 'stonewall-national-monument' }])
          : Response.json([]),
      ),
    );
    expect(await resolveSlugRedirect(env, '/venues/stonewall-national-monument-1')).toBe(
      '/place/stonewall-national-monument',
    );
  });
});

describe('/place/:slug crawler page', () => {
  const landmark = {
    id: 'p1',
    name: 'Homomonument',
    slug: 'homomonument',
    description: 'Three pink granite triangles on the Keizersgracht.',
    latitude: 52.3738,
    longitude: 4.884,
    image_url: null,
    seo_indexable: true,
    city_id: 'c1',
    parent_id: 'c1',
    parent_type: 'city',
    geo_landmark_profiles: [
      {
        landmark_kind: 'monument',
        address: 'Westermarkt',
        website: null,
        accessibility_notes: null,
      },
    ],
  };

  function stub(rows: Record<string, unknown>[]) {
    const requested: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const u = new URL(input);
        requested.push(u.toString());
        if (u.pathname.endsWith('/geo_places') && u.searchParams.get('slug'))
          return Response.json(rows);
        if (u.pathname.endsWith('/geo_places'))
          return Response.json([{ name: 'Amsterdam', slug: 'amsterdam', seo_indexable: true }]);
        return Response.json([]);
      }),
    );
    return requested;
  }

  it('renders the landmark with its city and repeats every visibility filter', async () => {
    const requested = stub([landmark]);
    const result = await resolveDetailRoute(env, '/place/homomonument');
    expect(result?.body).toContain('<h1>Homomonument</h1>');
    expect(result?.body).toContain('Monument in Amsterdam');
    expect(result?.body).toContain('href="/city/amsterdam"');
    expect(result?.meta.title).toContain('Homomonument, Amsterdam');
    expect(result?.indexable).toBe(true);
    const q = decodeURIComponent(requested.find((r) => r.includes('slug=eq.homomonument')) ?? '');
    for (const f of [
      'place_type=eq.landmark',
      'duplicate_of_id=is.null',
      'geo_landmark_profiles.needs_review=eq.false',
    ])
      expect(q).toContain(f);
  });

  it('leaves indexability to the row, not the path', () => {
    // /place was blanket-noindexed until this resolver existed; a described
    // landmark must not be held out by the path rule.
    expect(isIndexable('/place/homomonument')).toBe(true);
  });

  it('keeps a landmark with neither description nor location out of the index', async () => {
    stub([
      {
        ...landmark,
        description: null,
        latitude: null,
        longitude: null,
        geo_landmark_profiles: [{ landmark_kind: 'monument', address: null }],
      },
    ]);
    expect((await resolveDetailRoute(env, '/place/homomonument'))?.indexable).toBe(false);
  });

  it('answers a gated landmark with the gated placeholder, never its content', async () => {
    stub([{ ...landmark, safety_gated: true }]);
    const result = await resolveDetailRoute(env, '/place/homomonument');
    expect(result).not.toBeNull();
    expect(result?.body ?? '').not.toContain('Westermarkt');
    expect(result?.indexable).toBe(false);
  });
});
