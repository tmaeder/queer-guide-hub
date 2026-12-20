import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeHomeHeroPreload,
  homeHeroCitySlug,
  homeHeroRegion,
  regionHintMeta,
  homeHeroPreload,
  rendersHomeHero,
  resetHomeHeroMemoForTests,
} from './homeHeroPreload';
import { HOME_HERO_SIZES, HOME_HERO_WIDTHS } from '../../src/components/home/subway/homeHeroImage';
import { buildCfSrcSet } from '../../src/utils/cloudflareOptimizations';
import { parseEdgeRegionHint } from '../../src/lib/edgeRegionHint';

const CITY_PHOTO = 'https://img.queer.guide/city-images/berlin.jpg';
const GALLERY_A = 'https://img.queer.guide/city-images/a.jpg';
const GALLERY_B = 'https://img.queer.guide/city-images/b.jpg';

type Tables = Record<string, (params: Map<string, string>) => unknown[]>;

/** A fake PostgREST: one handler per table, recording each request. */
function fakeGet(tables: Tables) {
  const calls: Array<{ path: string; params: Map<string, string> }> = [];
  const get = vi.fn(async (path: string, params: [string, string][]) => {
    const map = new Map(params);
    calls.push({ path, params: map });
    const handler = tables[path];
    if (!handler) throw new Error(`unexpected ${path}`);
    return handler(map);
  });
  return { get, calls };
}

const asset = (id: string, url: string, sourceRef = id) => ({
  sort_order: 0,
  image_assets: {
    id,
    url,
    optimized_url: url,
    optimization_status: 'optimized',
    source_ref: sourceRef,
    attribution: null,
    license: null,
    alt_text: null,
  },
});

function berlin(gallery: unknown[] = [], cityOverrides: Record<string, unknown> = {}): Tables {
  return {
    countries: (p) => (p.get('code') === 'ilike.DE' ? [{ id: 'de', code: 'DE' }] : []),
    cities: (p) => {
      if (p.get('name') === 'ilike.Berlin')
        return [{ id: 'c-berlin', name: 'Berlin', slug: 'berlin' }];
      if (p.get('slug') === 'eq.berlin')
        return [{ id: 'c-berlin', image_url: CITY_PHOTO, image_flagged: false, ...cityOverrides }];
      if (p.get('slug') === 'eq.zuerich')
        return [{ id: 'c-zh', image_url: 'https://img.queer.guide/city-images/zh.jpg' }];
      return [];
    },
    image_asset_links: () => gallery,
  };
}

function srcsetOf(tag: string | null): string | undefined {
  return tag?.match(/imagesrcset="([^"]*)"/)?.[1].replace(/&amp;/g, '&');
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetHomeHeroMemoForTests();
});

describe('homepage hero preload', () => {
  it('preloads the city photo with the srcset and sizes the hero renders', async () => {
    const { get } = fakeGet(berlin());
    const tag = await computeHomeHeroPreload(get, { city: 'Berlin', country: 'DE' });
    expect(srcsetOf(tag)).toBe(buildCfSrcSet(CITY_PHOTO, HOME_HERO_WIDTHS));
    expect(tag).toContain(`imagesizes="${HOME_HERO_SIZES}"`);
  });

  it('preloads the first gallery photo when the gallery replaces the city photo', async () => {
    const { get } = fakeGet(berlin([asset('a', GALLERY_A), asset('b', GALLERY_B)]));
    const tag = await computeHomeHeroPreload(get, { city: 'Berlin', country: 'DE' });
    expect(srcsetOf(tag)).toBe(buildCfSrcSet(GALLERY_A, HOME_HERO_WIDTHS));
  });

  it('keeps the city photo when the gallery is one photo, or two copies of one', async () => {
    const one = fakeGet(berlin([asset('a', GALLERY_A)]));
    expect(srcsetOf(await computeHomeHeroPreload(one.get, { city: 'Berlin', country: 'DE' }))).toBe(
      buildCfSrcSet(CITY_PHOTO, HOME_HERO_WIDTHS),
    );
    const copies = fakeGet(berlin([asset('a', GALLERY_A, 'p1'), asset('b', GALLERY_B, 'p1')]));
    expect(
      srcsetOf(await computeHomeHeroPreload(copies.get, { city: 'Berlin', country: 'DE' })),
    ).toBe(buildCfSrcSet(CITY_PHOTO, HOME_HERO_WIDTHS));
  });

  it('applies the shared gallery filters and the RLS-visible anon path', async () => {
    const { get, calls } = fakeGet(berlin());
    await computeHomeHeroPreload(get, { city: 'Berlin', country: 'DE' });
    const gallery = calls.find((c) => c.path === 'image_asset_links')!;
    expect(gallery.params.get('entity_type')).toBe('eq.city');
    expect(gallery.params.get('entity_id')).toBe('eq.c-berlin');
    expect(gallery.params.get('image_assets.status')).toBe('eq.active');
    expect(gallery.params.get('image_assets.optimization_status')).toBe(
      'in.(optimized,cdn_optimized)',
    );
  });

  it('resolves the city INSIDE the visitor country, as the SPA does', async () => {
    const { get, calls } = fakeGet(berlin());
    expect(await homeHeroCitySlug(get, { city: 'Berlin', country: 'DE' })).toBe('berlin');
    const cityQuery = calls.find((c) => c.params.get('name'))!;
    expect(cityQuery.params.get('country_id')).toBe('eq.de');
    expect(cityQuery.params.get('duplicate_of_id')).toBe('is.null');
  });

  it('falls back to the homepage fallback city when there is no usable location', async () => {
    const { get } = fakeGet(berlin());
    expect(await homeHeroCitySlug(get, {})).toBe('zuerich');
    expect(await homeHeroCitySlug(get, { city: 'Berlin' })).toBe('zuerich');
    expect(await homeHeroCitySlug(get, { city: 'Nowhere', country: 'DE' })).toBe('zuerich');
    expect(await homeHeroCitySlug(get, { city: 'Berlin', country: 'XX' })).toBe('zuerich');
  });

  it('preloads nothing for a ghost city, and follows a merged one', async () => {
    const ghost = fakeGet(berlin([], { shell_status: 'ghost' }));
    expect(await computeHomeHeroPreload(ghost.get, { city: 'Berlin', country: 'DE' })).toBeNull();

    const merged = fakeGet({
      ...berlin(),
      cities: (p) => {
        if (p.get('name')) return [{ id: 'old', name: 'Berlin', slug: 'berlin' }];
        if (p.get('slug') === 'eq.berlin') return [{ id: 'old', duplicate_of_id: 'c-new' }];
        if (p.get('id') === 'eq.c-new') return [{ id: 'c-new', image_url: GALLERY_B }];
        return [];
      },
    });
    expect(
      srcsetOf(await computeHomeHeroPreload(merged.get, { city: 'Berlin', country: 'DE' })),
    ).toBe(buildCfSrcSet(GALLERY_B, HOME_HERO_WIDTHS));
  });

  it('only runs on the bare homepage', () => {
    expect(rendersHomeHero('/', new URLSearchParams())).toBe(true);
    expect(rendersHomeHero('/', new URLSearchParams('utm_source=x'))).toBe(true);
    expect(rendersHomeHero('/', new URLSearchParams('city=berlin'))).toBe(false);
    expect(rendersHomeHero('/venues', new URLSearchParams())).toBe(false);
  });
});

describe('homeHeroPreload (edge wrapper)', () => {
  function context(cf: Record<string, string>) {
    const pending: Promise<unknown>[] = [];
    const request = new Request('https://queer.guide/');
    Object.defineProperty(request, 'cf', { value: cf });
    return {
      pending,
      ctx: {
        request,
        env: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon' },
        waitUntil: (p: Promise<unknown>) => {
          pending.push(p);
        },
      },
    };
  }

  function stubSupabase(tables: Tables, status = 200) {
    const fetcher = vi.fn(async (input: string) => {
      if (status !== 200) return new Response('no', { status });
      const url = new URL(input);
      const table = url.pathname.split('/').pop()!;
      const params = new Map([...url.searchParams.entries()]);
      return new Response(JSON.stringify(tables[table]?.(params) ?? []), { status: 200 });
    });
    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal('caches', undefined);
    return fetcher;
  }

  it('never waits for a miss, and serves the answer to the next visitor from there', async () => {
    const fetcher = stubSupabase(berlin());
    const first = context({ city: 'Berlin', country: 'DE' });
    expect(await homeHeroPreload(first.ctx, 'build')).toBeNull();
    await Promise.all(first.pending);
    const calls = fetcher.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    const head = await homeHeroPreload(context({ city: 'Berlin', country: 'DE' }).ctx, 'build');
    expect(srcsetOf(head?.preload ?? null)).toBe(buildCfSrcSet(CITY_PHOTO, HOME_HERO_WIDTHS));
    expect(head?.region).toEqual({
      cityId: 'c-berlin',
      citySlug: 'berlin',
      cityName: 'Berlin',
      countryCode: 'DE',
      countryId: 'de',
      inferred: true,
    });
    expect(fetcher.mock.calls.length).toBe(calls);
    // A different location is its own entry.
    expect(
      await homeHeroPreload(context({ city: 'London', country: 'GB' }).ctx, 'build'),
    ).toBeNull();
  });

  it('does not remember a failed lookup', async () => {
    const fetcher = stubSupabase(berlin(), 500);
    const first = context({ city: 'Berlin', country: 'DE' });
    expect(await homeHeroPreload(first.ctx, 'build')).toBeNull();
    await Promise.allSettled(first.pending);
    const calls = fetcher.mock.calls.length;
    await homeHeroPreload(context({ city: 'Berlin', country: 'DE' }).ctx, 'build');
    expect(fetcher.mock.calls.length).toBeGreaterThan(calls);
  });

  it('does nothing without the anon key: the service role would bypass RLS', async () => {
    const fetcher = stubSupabase(berlin());
    const { ctx } = context({ city: 'Berlin', country: 'DE' });
    expect(
      await homeHeroPreload({ ...ctx, env: { SUPABASE_URL: 'https://example.supabase.co' } }, 'b'),
    ).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('IP region hint', () => {
  it('is the IP rung answer the SPA would compute', async () => {
    const { get } = fakeGet(berlin());
    expect(await homeHeroRegion(get, { city: 'Berlin', country: 'DE' })).toEqual({
      cityId: 'c-berlin',
      citySlug: 'berlin',
      cityName: 'Berlin',
      countryCode: 'DE',
      countryId: 'de',
      inferred: true,
    });
    // Country resolved, city did not: the country is kept, as in the SPA.
    expect(await homeHeroRegion(get, { city: 'Nowhere', country: 'DE' })).toEqual({
      cityId: null,
      citySlug: null,
      cityName: null,
      countryCode: 'DE',
      countryId: 'de',
      inferred: true,
    });
    // Neither resolved: only the raw country code, not inferred.
    expect(await homeHeroRegion(get, { city: 'Berlin', country: 'XX' })).toEqual({
      cityId: null,
      citySlug: null,
      cityName: null,
      countryCode: 'XX',
      countryId: null,
      inferred: false,
    });
  });

  it('round-trips through the meta tag, escaped', () => {
    const region = {
      cityId: 'c1',
      citySlug: 'x',
      cityName: 'Saint-"Quote" <&>',
      countryCode: 'FR',
      countryId: 'fr',
      inferred: true,
    };
    const tag = regionHintMeta(region);
    expect(tag).not.toContain('<&>');
    const content = tag.match(/content="([^"]*)"/)![1];
    const unescaped = content
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&amp;/g, '&');
    expect(parseEdgeRegionHint(unescaped)).toEqual(region);
  });
});
