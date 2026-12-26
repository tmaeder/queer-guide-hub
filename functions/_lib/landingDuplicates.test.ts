import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveLandingRoute } from './landing';

// /pride/2027/s-o-paulo listed one parade six times with five dates: five of the
// rows had been merged into the official one and only redirect to it.
const env = {
  SUPABASE_URL: 'https://x.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'k',
  ASSETS: { fetch: globalThis.fetch },
};

const event = (slug: string, date: string, extra: Record<string, unknown> = {}) => ({
  slug,
  title: `Title ${slug}`,
  city: 'São Paulo',
  cities: { slug: 's-o-paulo', name: 'São Paulo' },
  country: 'BR',
  start_date: date,
  is_featured: true,
  duplicate_of_id: null,
  status: 'active',
  ...extra,
});
const EVENTS = [
  event('parada', '2027-05-30'),
  event('gay-pride-a', '2027-05-26', { duplicate_of_id: 'parada' }),
  event('gay-pride-b', '2027-06-06', { duplicate_of_id: 'parada' }),
  event('called-off', '2027-06-08', { status: 'cancelled' }),
];
const VENUES = [
  { slug: 'bar', name: 'Bar', duplicate_of_id: null, review_status: 'approved' },
  { slug: 'bar-copy', name: 'Bar copy', duplicate_of_id: 'bar', review_status: 'approved' },
  { slug: 'bar-archived', name: 'Bar gone', duplicate_of_id: null, review_status: 'archived' },
];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00Z'), toFake: ['Date'] });
  // Applies the filters the way PostgREST would, so a dropped one shows on the page.
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input);
      const q = url.searchParams;
      const live = <T extends { duplicate_of_id: string | null }>(rows: T[]) =>
        q.get('duplicate_of_id') === 'is.null' ? rows.filter((r) => !r.duplicate_of_id) : rows;
      if (url.pathname.endsWith('/cities')) {
        return new Response(JSON.stringify([{ id: 'c1', name: 'São Paulo', slug: 's-o-paulo' }]));
      }
      if (url.pathname.endsWith('/venues')) {
        return new Response(
          JSON.stringify(
            live(VENUES).filter(
              (v) => q.get('review_status') !== 'neq.archived' || v.review_status !== 'archived',
            ),
          ),
        );
      }
      return new Response(
        JSON.stringify(
          live(EVENTS).filter(
            (e) => q.get('status') !== 'not.in.(cancelled,unconfirmed)' || e.status !== 'cancelled',
          ),
        ),
      );
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const cards = (html: string) =>
  [...html.matchAll(/class="card"><h3><a href="([^"]+)"/g)].map((m) => m[1]);

describe('landing pages list each event and venue once', () => {
  it.each([
    '/pride/2027',
    '/pride/2027/world',
    '/pride/2027/region/americas',
    '/pride/2027/s-o-paulo',
  ])('%s shows only the surviving event', async (path) => {
    const html = await (await resolveLandingRoute(env, path))!.text();
    expect(cards(html)).toEqual(['/events/parada']);
  });

  it('counts without duplicates, so the threshold and the totals are real', async () => {
    const year = await (await resolveLandingRoute(env, '/pride/2027'))!.text();
    expect(year).toContain('São Paulo</a> — 1 event<');
    const region = await (await resolveLandingRoute(env, '/pride/2027/region/americas'))!.text();
    expect(region).toContain('<strong>1</strong> pride across');
    const city = await (await resolveLandingRoute(env, '/pride/2027/s-o-paulo'))!.text();
    expect(city).toContain('noindex');
  });

  it('leaves merged and archived venues out of the identity lists', async () => {
    const html = await (await resolveLandingRoute(env, '/spaces/lesbian'))!.text();
    expect(cards(html)).toEqual(['/venues/bar']);
  });
});

describe('totals and city links', () => {
  const serve = (rows: Record<string, unknown>[]) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const q = new URL(input).searchParams;
        const from = Number(q.get('offset') ?? 0);
        return new Response(JSON.stringify(rows.slice(from, from + Number(q.get('limit')))));
      }),
    );

  it('counts every event, past the old limits and past one database page', async () => {
    serve(
      Array.from({ length: 2300 }, (_, i) =>
        event(`e${i}`, '2027-06-01', {
          city: `Town ${i % 400}`,
          cities: { slug: `town-${i % 400}`, name: `Town ${i % 400}` },
        }),
      ),
    );
    const year = await (await resolveLandingRoute(env, '/pride/2027'))!.text();
    expect(year).toContain('Pride by city (400)');
    expect(year.match(/href="\/pride\/2027\/town-/g)).toHaveLength(400);
    const region = await (await resolveLandingRoute(env, '/pride/2027/region/americas'))!.text();
    expect(region).toContain('<strong>2300</strong> prides');
  });

  it('links the stored city slug, merges spellings and does not link unknown cities', async () => {
    serve([
      event('a', '2027-06-01', {
        city: 'Dusseldorf',
        cities: { slug: 'duesseldorf', name: 'Düsseldorf' },
      }),
      event('b', '2027-06-02', {
        city: 'Düsseldorf',
        cities: { slug: 'duesseldorf', name: 'Düsseldorf' },
      }),
      event('c', '2027-06-03', { city: 'Snowshoe', cities: null }),
    ]);
    const html = await (await resolveLandingRoute(env, '/pride/2027'))!.text();
    expect(html).toContain('<a href="/pride/2027/duesseldorf">Düsseldorf</a> — 2 events');
    expect(html).toContain('<li>Snowshoe — 1 event</li>');
  });
});
