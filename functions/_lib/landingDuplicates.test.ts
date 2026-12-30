import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveLandingRoute } from './landing';

// /pride/2027/s-o-paulo listed one parade six times with five dates: five of the
// rows had been merged into the official one and only redirect to it.
const env = {
  SUPABASE_URL: 'https://x.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'k',
  SUPABASE_ANON_KEY: 'anon',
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

describe('Pride landing dates distinguish projected months from confirmed calendar days', () => {
  const pride = (slug: string, date: string, extra: Record<string, unknown> = {}) => ({
    ...event(slug, date),
    city: 'Boston',
    cities: { slug: 'boston', name: 'Boston' },
    city_id: 'boston-city',
    country: 'US',
    address: 'Boston venue',
    date_status: 'confirmed',
    event_type: 'pride',
    safety_gated: false,
    is_public: true,
    ...extra,
  });
  // Deliberately out of order. Preserve the existing server sort and all filters.
  const rows = [
    pride('confirmed', '2027-06-19T20:00:00+00:00'),
    pride('legacy', '2027-06-20', { date_status: null }),
    pride('projected-first', '2027-06-01T00:00:00+00:00', { date_status: 'projected' }),
    pride('gated', '2027-06-01', { safety_gated: true }),
    pride('private', '2027-06-02', { is_public: false }),
    pride('duplicate', '2027-06-03', { duplicate_of_id: 'confirmed' }),
    pride('cancelled', '2027-06-04', { status: 'cancelled' }),
    pride('unconfirmed', '2027-06-06', { status: 'unconfirmed' }),
    pride('projected-second', '2027-06-05T00:00:00+00:00', { date_status: 'projected' }),
    pride('other-kind', '2027-06-07', { event_type: 'festival' }),
    pride('other-year', '2028-06-01'),
    pride('projected-third', '2027-06-12T00:00:00+00:00', { date_status: 'projected' }),
  ];
  const projections: URLSearchParams[] = [];
  const servePrideRows = (country: 'US' | 'DE') => {
    projections.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const url = new URL(input);
        const q = url.searchParams;
        if (url.pathname.endsWith('/cities')) {
          return new Response(
            JSON.stringify([{ id: 'boston-city', name: 'Boston', slug: 'boston' }]),
          );
        }
        projections.push(q);
        const sourceRows =
          country === 'US' ? rows : rows.map((row) => ({ ...row, country, city: 'Berlin' }));
        let results = sourceRows.filter(
          (row) =>
            (!q.get('country') || q.get('country')?.includes(`"${row.country}"`)) &&
            (q.get('event_type') !== 'eq.pride' || row.event_type === 'pride') &&
            (q.get('safety_gated') !== 'eq.false' || !row.safety_gated) &&
            (q.get('is_public') !== 'eq.true' || row.is_public) &&
            (q.get('duplicate_of_id') !== 'is.null' || !row.duplicate_of_id) &&
            (q.get('status') !== 'not.in.(cancelled,unconfirmed)' ||
              !['cancelled', 'unconfirmed'].includes(row.status)) &&
            q
              .getAll('start_date')
              .every((condition) =>
                condition.startsWith('gte.')
                  ? row.start_date >= condition.slice(4)
                  : condition.startsWith('lt.')
                    ? row.start_date < condition.slice(3)
                    : true,
              ),
        );
        if (q.get('order')?.startsWith('start_date.asc')) {
          results = [...results].sort((a, b) => a.start_date.localeCompare(b.start_date));
        }
        // Model PostgREST projection: a row has no date_status unless requested.
        const hasDateStatus = q.get('select')?.split(',').includes('date_status');
        return new Response(
          JSON.stringify(
            results.map((row) => ({
              ...row,
              date_status: hasDateStatus ? row.date_status : undefined,
            })),
          ),
        );
      }),
    );
  };

  it.each([
    '/pride/2027',
    '/pride/2027/world',
    '/pride/2027/region/americas',
    '/pride/2027/region/europe',
    '/pride/2027/boston',
  ])('%s shows expected months without changing dates, links or visibility', async (path) => {
    servePrideRows(path.endsWith('/europe') ? 'DE' : 'US');
    const html = await (await resolveLandingRoute(env, path))!.text();
    expect(cards(html)).toEqual([
      '/events/projected-first',
      '/events/projected-second',
      '/events/projected-third',
      '/events/confirmed',
      '/events/legacy',
    ]);
    expect(html.match(/Expected June 2027/g)).toHaveLength(3);
    expect(html).toContain('2027-06-19');
    expect(html).toContain('2027-06-20');
    for (const guessed of ['2027-06-01', '2027-06-05', '2027-06-12']) {
      expect(html).not.toContain(guessed);
    }
    expect(html).toContain(`<link rel="canonical" href="https://queer.guide${path}">`);
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).not.toContain('noindex');
    expect(projections).toHaveLength(1);
    const query = projections[0];
    expect(query.get('select')?.split(',')).toContain('date_status');
    expect(query.get('event_type')).toBe('eq.pride');
    expect(query.get('safety_gated')).toBe('eq.false');
    expect(query.get('is_public')).toBe('eq.true');
    expect(query.get('duplicate_of_id')).toBe('is.null');
    expect(query.get('status')).toBe('not.in.(cancelled,unconfirmed)');
    expect(query.getAll('start_date')).toEqual(['gte.2027-01-01', 'lt.2028-01-01']);
    expect(query.get('order')).toMatch(/^start_date\.asc/);
    if (path.endsWith('/boston')) expect(query.get('city_id')).toBe('eq.boston-city');
    if (path.endsWith('/americas')) expect(query.get('country')).toContain('"US"');
    if (path.endsWith('/europe')) expect(query.get('country')).toContain('"DE"');
  });
});

describe('Pride landing confirmed dates use event-local calendar day', () => {
  const fixtures = [
    // Exact public Midsumma event, Jan 31 10:00–15:00 AEDT.
    event('midsumma', '2027-01-30T23:00:00Z', {
      end_date: '2027-01-31T04:00:00Z',
      timezone: 'Australia/Melbourne',
    }),
    event('day-marker', '2027-06-18T00:00:00Z', {
      timezone: 'America/Los_Angeles',
      start_precision: 'day',
    }),
    event('legacy-day', '2027-06-19T00:00:00Z', {
      end_date: '2027-06-19T23:59:00Z',
      timezone: 'America/Los_Angeles',
    }),
    event('real-midnight', '2027-06-20T00:00:00Z', {
      timezone: 'America/Los_Angeles',
      start_precision: 'minute',
    }),
    event('before-dst-switch', '2027-11-07T04:30:00Z', {
      timezone: 'America/New_York',
      start_precision: 'datetime',
    }),
    event('after-dst-switch', '2027-11-08T04:30:00Z', {
      timezone: 'America/New_York',
      start_precision: 'datetime',
    }),
    event('unknown-zone', '2027-06-21T23:30:00Z', { timezone: null }),
    event('invalid-zone', '2027-06-22T23:30:00Z', { timezone: 'Not/AZone' }),
    event('projected-month', '2027-05-31T23:00:00Z', {
      timezone: 'Australia/Melbourne',
      date_status: 'projected',
    }),
  ];

  it.each(['/pride/2027', '/pride/2027/world', '/pride/2027/region/oceania', '/pride/2027/boston'])(
    '%s preserves source precision, timezone, projected date and exact card links',
    async (path) => {
      const querySelections: string[][] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string) => {
          const url = new URL(input);
          if (url.pathname.endsWith('/cities'))
            return new Response(JSON.stringify([{ id: 'c1', name: 'Boston', slug: 'boston' }]));
          const selected = url.searchParams.get('select')?.split(',') ?? [];
          querySelections.push(selected);
          return new Response(
            JSON.stringify(
              fixtures.map((fixture) =>
                Object.fromEntries(
                  Object.entries({
                    date_status: 'confirmed',
                    ...fixture,
                  }).filter(([key]) =>
                    selected.some((field) => field === key || field.startsWith(key + ':')),
                  ),
                ),
              ),
            ),
          );
        }),
      );
      const html = await (await resolveLandingRoute(env, path))!.text();
      const expected = [
        ['midsumma', '2027-01-31'],
        ['day-marker', '2027-06-18'],
        ['legacy-day', '2027-06-19'],
        ['real-midnight', '2027-06-19'],
        ['before-dst-switch', '2027-11-07'],
        ['after-dst-switch', '2027-11-07'],
        ['unknown-zone', '2027-06-21'],
        ['invalid-zone', '2027-06-22'],
        ['projected-month', 'Expected May 2027'],
      ];
      for (const [slug, label] of expected) {
        expect(html).toContain(
          `<a href="/events/${slug}">Title ${slug}</a></h3><div class="meta">${label}`,
        );
      }
      expect(querySelections).toHaveLength(1);
      expect(querySelections[0]).toEqual(
        expect.arrayContaining([
          'start_date',
          'end_date',
          'date_status',
          'timezone',
          'start_precision:field_provenance->start_date->>precision',
          'end_precision:field_provenance->end_date->>precision',
        ]),
      );
      expect(querySelections[0]).not.toContain('field_provenance');
    },
  );
});
