import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveDetailRoute, resolveSlugRedirect, isPublicDirectoryRedirectTarget } from './detail';
import { DirectoryUnavailable } from './directoryVisibility';
import { fetchRows } from './sitemap';
import { onRequest as venuesSitemap } from '../sitemap-venues.xml';
import { onRequest as spotsSitemap } from '../sitemap-spots.xml';

const env = {
  SUPABASE_URL: 'https://synthetic.example',
  SUPABASE_SERVICE_ROLE_KEY: 'service-fixture',
  SUPABASE_ANON_KEY: 'public-fixture',
  ASSETS: { fetch: vi.fn(async () => new Response('test-build')) },
};
const auth = (init: RequestInit | undefined) => new Headers(init?.headers).get('Authorization');
const mock = (fn: (url: URL, init?: RequestInit) => Response | Promise<Response>) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => fn(new URL(url), init)),
  );
const supported = {
  id: 'v1',
  slug: 'eligible',
  name: 'Eligible venue',
  safety_gated: false,
  review_status: 'approved',
};
const hidden = {
  id: 'v2',
  slug: 'hidden',
  name: 'Not eligible',
  safety_gated: false,
  review_status: 'approved',
};
afterEach(() => vi.unstubAllGlobals());

describe('public directory reads', () => {
  it.each(['venues', 'organizations'])(
    'uses the anon policy before the limit for %s',
    async (table) => {
      mock((url, init) => {
        expect(auth(init)).toBe('Bearer public-fixture');
        expect(url.searchParams.get('limit')).toBe('1');
        expect(url.searchParams.get('safety_gated')).toBe('eq.false');
        return Response.json([supported]);
      });
      expect(await fetchRows(env, table, 'slug', 'safety_gated=eq.false', 1)).toEqual([supported]);
    },
  );
  it('does not fallback to service role when the public key is missing', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await expect(
      fetchRows({ ...env, SUPABASE_ANON_KEY: undefined }, 'venues', 'slug'),
    ).rejects.toBeInstanceOf(DirectoryUnavailable);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('rejects partial pages instead of publishing incomplete XML', async () => {
    let count = 0;
    mock(() =>
      ++count === 1
        ? Response.json(Array.from({ length: 1000 }, (_, id) => ({ id: String(id) })))
        : new Response('unavailable', { status: 503 }),
    );
    await expect(fetchRows(env, 'venues', 'slug')).rejects.toBeInstanceOf(DirectoryUnavailable);
    expect(count).toBe(2);
  });
  it('keeps the non-directory service reads unchanged', async () => {
    mock((_url, init) => {
      expect(auth(init)).toBe('Bearer service-fixture');
      return Response.json([]);
    });
    expect(await fetchRows(env, 'events', 'id')).toEqual([]);
  });
  it('returns no detail/metadata when native RLS hides an unchecked listing, and keeps a supported one', async () => {
    mock((url, init) => {
      if (url.pathname.endsWith('/venues')) {
        expect(auth(init)).toBe('Bearer public-fixture');
        return Response.json(url.searchParams.get('slug') === 'eq.eligible' ? [supported] : []);
      }
      if (url.pathname.endsWith('/rpc/gated_entity_exists')) return Response.json(false);
      return Response.json([]);
    });
    expect(await resolveDetailRoute(env, '/venues/hidden')).toBeNull();
    const detail = await resolveDetailRoute(env, '/venues/eligible');
    expect(detail?.meta.title).toContain(supported.name);
    expect(detail?.jsonLd).not.toContain(hidden.name);
  });
  it('distinguishes temporary failure from an absent public row', async () => {
    mock(() => new Response('unavailable', { status: 503 }));
    await expect(resolveDetailRoute(env, '/venues/unknown')).rejects.toBeInstanceOf(
      DirectoryUnavailable,
    );
    await expect(
      isPublicDirectoryRedirectTarget(env, '/organizations/unknown'),
    ).rejects.toBeInstanceOf(DirectoryUnavailable);
  });
  it('keeps only a visible canonical target from a legacy donor chain', async () => {
    let visible = false;
    mock((url, init) => {
      if (url.pathname.endsWith('/venue_slug_redirects'))
        return Response.json([{ venue_id: 'donor' }]);
      if (url.pathname.endsWith('/venues')) {
        if (url.searchParams.get('select')?.startsWith('duplicate_of_id')) {
          expect(auth(init)).toBe('Bearer service-fixture');
          return Response.json([
            { duplicate_of_id: url.searchParams.get('id') === 'eq.donor' ? 'v1' : null },
          ]);
        }
        expect(auth(init)).toBe('Bearer public-fixture');
        return Response.json(visible ? [supported] : []);
      }
      return Response.json([]);
    });
    expect(await resolveSlugRedirect(env, '/venues/old')).toBeNull();
    visible = true;
    expect(await resolveSlugRedirect(env, '/venues/old')).toBe('/venues/eligible');
  });
  it('does not advertise a hidden organization via venue reclassification', async () => {
    mock((url, init) => {
      if (url.pathname.endsWith('/venue_reclassification_redirects'))
        return Response.json([{ target_kind: 'organizations', target_slug: 'hidden' }]);
      if (url.pathname.endsWith('/organizations')) expect(auth(init)).toBe('Bearer public-fixture');
      return Response.json([]);
    });
    expect(await resolveSlugRedirect(env, '/venues/old')).toBeNull();
  });
});

describe('live public sitemap visibility', () => {
  const ctx = (path: string, spots = false) => ({
    request: new Request('https://queer.guide' + path),
    env: { ...env, SPOTS_CANONICAL: spots ? '1' : undefined },
    waitUntil: vi.fn(),
  });
  it.each([
    [venuesSitemap, '/sitemap-venues.xml', false],
    [spotsSitemap, '/sitemap-spots.xml', true],
  ] as const)(
    'never reuses an earlier visible URL after a native hold',
    async (handler, path, spots) => {
      let visible = true;
      mock((url, init) => {
        expect(auth(init)).toBe('Bearer public-fixture');
        return Response.json(url.pathname.endsWith('/venues') && visible ? [supported] : []);
      });
      const first = await handler(ctx(path, spots) as never);
      expect(first.headers.get('Cache-Control')).toBe('no-store');
      expect(await first.text()).toContain('/eligible</loc>');
      visible = false;
      const second = await handler(ctx(path, spots) as never);
      expect(await second.text()).not.toContain('/eligible</loc>');
    },
  );
  it('returns retryable 503 no-store, not empty success, on directory failure', async () => {
    mock(() => new Response('unavailable', { status: 502 }));
    const response = await venuesSitemap(ctx('/sitemap-venues.xml') as never);
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Retry-After')).toBe('60');
  });
});

describe('event-only public place', () => {
  const event = {
    id: 'event-id',
    venue_id: 'hidden-venue-id',
    slug: 'event',
    title: 'Public performance',
    description: 'A performance',
    city: 'Example city',
    country: 'XX',
    status: 'active',
    start_date: '2027-02-01T12:00:00Z',
    venue_name: 'Event-specific name',
    address: null,
    safety_gated: false,
  };
  it('fills only missing event-owned text from the existing anon RPC, without exposing a venue relation', async () => {
    mock((url, init) => {
      if (url.pathname.endsWith('/events') && url.searchParams.has('slug'))
        return Response.json([event]);
      if (url.pathname.endsWith('/rpc/directory_event_place')) {
        expect(auth(init)).toBe('Bearer public-fixture');
        expect(JSON.parse(String(init?.body))).toEqual({ p_event: 'event-id' });
        return Response.json({ name: 'Directory name', address: '1 Public Street' });
      }
      if (url.pathname.endsWith('/venues')) throw new Error('must not fetch hidden venue');
      return Response.json([]);
    });
    const result = await resolveDetailRoute(env, '/events/event');
    expect(result?.body).toContain('Event-specific name');
    expect(result?.body).toContain('1 Public Street');
    expect(result?.body).not.toContain('Directory name');
    expect(result?.jsonLd).not.toContain('hidden-venue-id');
    expect(result?.liveDirectoryPlace).toBe(true);
  });
  it.each([null, { name: 'no', address: 'no', latitude: 1 }, { name: 5, address: 'no' }])(
    'does not adopt a null or malformed fallback',
    async (place) => {
      mock((url) =>
        url.pathname.endsWith('/events') && url.searchParams.has('slug')
          ? Response.json([event])
          : url.pathname.endsWith('/rpc/directory_event_place')
            ? Response.json(place)
            : Response.json([]),
      );
      const result = await resolveDetailRoute(env, '/events/event');
      expect(result?.body).toContain('Event-specific name');
      expect(result?.body).not.toContain('1 Public Street');
    },
  );
});

describe('public HTTP visibility and alias switch', () => {
  const request = async (path: string, spots = false) => {
    const { onRequest } = await import('../_middleware');
    return onRequest({
      request: new Request('https://queer.guide' + path),
      env: { ...env, SPOTS_CANONICAL: spots ? '1' : undefined },
      next: vi.fn(
        async () =>
          new Response(
            '<!doctype html><html><head></head><body><div id="root"></div></body></html>',
            { headers: { 'Content-Type': 'text/html' } },
          ),
      ),
      waitUntil: vi.fn(),
    } as never);
  };
  it('does not redirect a hidden venue to a new canonical spots URL', async () => {
    mock((url) =>
      url.pathname.endsWith('/rpc/gated_entity_exists') ? Response.json(false) : Response.json([]),
    );
    const response = await request('/venues/hidden', true);
    expect(response.status).toBe(404);
    expect(response.headers.get('Location')).toBeNull();
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).not.toContain('Not eligible');
  });
  it('returns a real signed-out 404 with no canonical or listing metadata for a hidden row', async () => {
    mock((url) =>
      url.pathname.endsWith('/rpc/gated_entity_exists') ? Response.json(false) : Response.json([]),
    );
    const response = await request('/venues/hidden');
    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body = await response.text();
    expect(body).not.toContain('Not eligible');
    expect(body).not.toContain('application/ld+json');
    expect(body).toContain('noindex');
  });
  it('returns retryable 503 no-store instead of misrepresenting an unavailable directory', async () => {
    mock(() => new Response('unavailable', { status: 503 }));
    const response = await request('/venues/hidden', true);
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Location')).toBeNull();
  });
  it('preserves a supported venue canonical redirect with fresh native proof', async () => {
    mock((url, init) => {
      if (url.pathname.endsWith('/venues')) {
        expect(auth(init)).toBe('Bearer public-fixture');
        return Response.json([supported]);
      }
      return Response.json([]);
    });
    const response = await request('/venues/eligible', true);
    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe('/spots/eligible');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});
