/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/test-utils';

/**
 * The edge preloads the homepage hero (functions/_lib/homeHeroPreload.ts). That
 * only helps if HomeCityFeature then requests the SAME srcset/sizes for the SAME
 * photo. These tests render the real component and compare against the tag, so a
 * change to either side alone fails here instead of downloading the hero twice.
 */
const state = vi.hoisted(() => ({
  city: undefined as Record<string, unknown> | undefined,
  photos: [] as Array<{
    url: string;
    attribution: string | null;
    license: string | null;
    alt: string | null;
  }>,
}));

vi.mock('@/components/home/homeRegionContext', () => ({
  useHomeRegionContext: () => ({
    cityId: null,
    citySlug: null,
    cityName: null,
    countryId: null,
    countryCode: null,
    countryName: null,
    source: 'none',
    inferred: false,
    loading: false,
    setRegion: () => {},
  }),
}));
vi.mock('@/hooks/usePlaces', () => ({ useOptimizedCity: () => ({ city: state.city }) }));
vi.mock('@/hooks/useEvents', () => ({ useEventsQuery: () => ({ events: [] }) }));
vi.mock('@/hooks/useCityPhotos', () => ({ useCityPhotos: () => ({ data: state.photos }) }));
vi.mock('../CityNetwork', () => ({ CityNetwork: () => <svg data-testid="net" /> }));

import { HomeCityFeature } from '../HomeCityFeature';
import {
  cityPhotosUrl,
  citySlugUrl,
  countryUrl,
  homeHeroPreload,
  homeHeroPreloadFor,
  ipCityUrl,
  rendersHomeHero,
  resetHomeHeroCacheForTests,
} from '../../../../../functions/_lib/homeHeroPreload';

const IMG_CITY = 'https://img.queer.guide/aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa.jpg';
const IMG_G1 = 'https://img.queer.guide/bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb.jpg';
const IMG_G2 = 'https://img.queer.guide/cccccccc-3333-4333-8333-cccccccccccc.jpg';

function parse(tag: string) {
  const doc = new DOMParser().parseFromString(`<head>${tag}</head>`, 'text/html');
  const el = doc.head.firstElementChild;
  if (!el) throw new Error(`nothing parsed from ${tag}`);
  return el;
}

function asset(id: string, url: string, sourceRef: string | null = id) {
  return {
    sort_order: 0,
    image_assets: {
      id,
      url,
      optimized_url: null,
      optimization_status: 'optimized',
      source_ref: sourceRef,
      attribution: null,
      license: null,
      alt_text: null,
    },
  };
}

const city = {
  id: 'c1',
  name: 'Zurich',
  slug: 'zuerich',
  image_url: IMG_CITY,
  curated_image_url: null,
  image_flagged: false,
  timezone: 'Europe/Zurich',
};

beforeEach(() => {
  state.city = undefined;
  state.photos = [];
});

describe('homepage hero preload matches the rendered <img>', () => {
  it('single city photo: same srcset, sizes and fetchpriority', () => {
    state.city = city;
    const tag = homeHeroPreloadFor(city, [asset('a1', IMG_G1)]);
    expect(tag).not.toBeNull();
    const link = parse(tag!);
    const { container } = renderWithProviders(<HomeCityFeature />);
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img!.getAttribute('srcset')).toBe(link.getAttribute('imagesrcset'));
    expect(img!.getAttribute('sizes')).toBe(link.getAttribute('imagesizes'));
    expect(img!.getAttribute('srcset')).toContain('aaaaaaaa');
    expect(link.getAttribute('fetchpriority')).toBe('high');
  });

  it('several distinct gallery photos: preloads the first gallery photo the page opens on', () => {
    state.city = city;
    state.photos = [
      { url: IMG_G1, attribution: null, license: null, alt: null },
      { url: IMG_G2, attribution: null, license: null, alt: null },
    ];
    const tag = homeHeroPreloadFor(city, [asset('a1', IMG_G1), asset('a2', IMG_G2)]);
    const { container } = renderWithProviders(<HomeCityFeature />);
    const img = container.querySelector('img')!;
    expect(img.getAttribute('srcset')).toContain('bbbbbbbb');
    expect(img.getAttribute('srcset')).toBe(parse(tag!).getAttribute('imagesrcset'));
  });

  it('a mirrored duplicate is one photo, so the city photo wins', () => {
    const tag = homeHeroPreloadFor(city, [asset('a1', IMG_G1, 'p1'), asset('a2', IMG_G2, 'p1')]);
    expect(parse(tag!).getAttribute('imagesrcset')).toContain('aaaaaaaa');
  });

  it('the hero image paints without the lazy fade', () => {
    state.city = city;
    const { container } = renderWithProviders(<HomeCityFeature />);
    const img = container.querySelector('img')!;
    expect(img.className).not.toContain('img-lazy-fade');
    expect(img.getAttribute('fetchpriority')).toBe('high');
    expect(img.getAttribute('loading')).toBe('eager');
  });

  it('no preload for a ghost, a merged row, or a city with no resizable photo', () => {
    expect(homeHeroPreloadFor({ ...city, shell_status: 'ghost' }, [])).toBeNull();
    expect(homeHeroPreloadFor({ ...city, duplicate_of_id: 'x' }, [])).toBeNull();
    expect(homeHeroPreloadFor({ ...city, image_url: null }, [])).toBeNull();
    expect(homeHeroPreloadFor(null, [])).toBeNull();
  });
});

describe('rendersHomeHero', () => {
  it('only the bare homepage, tracking tags allowed', () => {
    expect(rendersHomeHero('/', new URLSearchParams())).toBe(true);
    expect(rendersHomeHero('/', new URLSearchParams('utm_source=x'))).toBe(true);
    expect(rendersHomeHero('/', new URLSearchParams('q=x'))).toBe(false);
    expect(rendersHomeHero('/events', new URLSearchParams())).toBe(false);
  });
});

describe('homeHeroPreload (edge ladder)', () => {
  const env = { SUPABASE_URL: 'https://db.example', SUPABASE_ANON_KEY: 'anon' };
  const calls: string[] = [];
  let responses: Record<string, unknown[]>;

  beforeEach(() => {
    resetHomeHeroCacheForTests();
    calls.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url);
        const key = Object.keys(responses).find((k) => url.startsWith(k));
        return new Response(JSON.stringify(key ? responses[key] : []), { status: 200 });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('uses the IP city when it resolves inside the IP country', async () => {
    responses = {
      [countryUrl(env, 'DE')]: [{ id: 'de' }],
      [ipCityUrl(env, 'Berlin', 'de')]: [{ ...city, id: 'b1', image_url: IMG_G1 }],
      [cityPhotosUrl(env, 'b1')]: [],
    };
    const tag = await homeHeroPreload(env, { city: 'Berlin', country: 'DE' });
    expect(tag).toContain('bbbbbbbb');
    expect(calls.some((u) => u.includes('slug=eq.zuerich'))).toBe(false);
  });

  it('falls back to the homepage fallback city when the IP city is unknown', async () => {
    responses = {
      [citySlugUrl(env, 'zuerich')]: [city],
      [cityPhotosUrl(env, 'c1')]: [],
    };
    const tag = await homeHeroPreload(env, { city: 'Nowhere', country: 'DE' });
    expect(tag).toContain('aaaaaaaa');
  });

  it('never holds the page for a slow lookup, and finishes it in the background', async () => {
    responses = { [citySlugUrl(env, 'zuerich')]: [city], [cityPhotosUrl(env, 'c1')]: [] };
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        await new Promise((r) => setTimeout(r, 600));
        return realFetch(url);
      }),
    );
    const pending: Promise<unknown>[] = [];
    const t0 = Date.now();
    expect(await homeHeroPreload(env, {}, (p) => pending.push(p))).toBeNull();
    expect(Date.now() - t0).toBeLessThan(550);
    expect(pending).toHaveLength(1);
    await pending[0];
    vi.stubGlobal('fetch', realFetch);
    // The background work filled the memo: the next request is instant.
    expect(await homeHeroPreload(env, {})).toContain('aaaaaaaa');
  });

  it('memoizes per location and never throws', async () => {
    responses = { [citySlugUrl(env, 'zuerich')]: [city], [cityPhotosUrl(env, 'c1')]: [] };
    await homeHeroPreload(env, {});
    const n = calls.length;
    await homeHeroPreload(env, {});
    expect(calls.length).toBe(n);

    resetHomeHeroCacheForTests();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('down'))),
    );
    await expect(homeHeroPreload(env, {})).resolves.toBeNull();
  });
});
