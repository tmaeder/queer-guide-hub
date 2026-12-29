import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  publicVenueDiscoveryFilter,
  publicVenueListDiscoveryFilter,
} from '../../../functions/_lib/venueDiscovery';

/**
 * The hub pages served Googlebot ZERO links to any detail page.
 *
 * Measured on production 2026-09-10: of ~65 `href`s on /venues, 57 were
 * `/assets/*` bundles and 5 were site nav. None pointed at a venue — and the
 * same held for /cities, /tags, /personalities and /events. All 61,718 sitemap
 * URLs were therefore sitemap-only, with no internal link equity and no crawl
 * path. functions/_lib/hubLinks.ts closes that.
 *
 * Two things are guarded here, and the SECOND is the one that matters:
 *
 *  1. The block renders, and only for hub paths.
 *  2. THE SAFETY GATE. fetchRows PREFERS the service-role key and so BYPASSES
 *     RLS. If `safety_gated=eq.false` is ever dropped from a venue, event or
 *     hotel filter, this module publishes rows in criminalizing countries to
 *     anonymous crawlers. That is an outing risk, not a ranking regression, and
 *     it is exactly the defect that previously hit villageDetail and
 *     personalityDetail. `cities`/`countries` have no such column by design.
 */

const hubLinksSrc = readFileSync(join(process.cwd(), 'functions/_lib/hubLinks.ts'), 'utf8');

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

/** Extract every PostgREST filter string literal from a source file. */
function filterLiterals(src: string): string[] {
  return [...src.matchAll(/'([^']*(?:slug=not\.is\.null|seo_indexable=)[^']*)'/g)].map((m) => m[1]);
}

const FIXED_TIME = new Date('2026-12-28T12:00:00Z');

/** Parse each table's own spec, never borrowing the next spec's filter. A
 * shared filter is allowed only for the explicitly known venue discovery
 * helper, whose actual deterministic output is still tested below. */
function hubFilters(): { table: string; filter: string }[] {
  return [...hubLinksSrc.matchAll(/table: '([^']+)',([\s\S]*?)(?=\btable: '|$)/g)].map(
    ([, table, block]) => {
      const match = /filter:\s*(?:'([^']+)'|`([^`]+)`|(publicVenueListDiscoveryFilter)\b)/.exec(
        block,
      );
      expect(match, `no filter found for ${table}`).not.toBeNull();
      if (match![3]) {
        expect(table).toBe('venues');
        return { table, filter: publicVenueListDiscoveryFilter(FIXED_TIME) };
      }
      return { table, filter: match![1] ?? match![2] };
    },
  );
}

describe('hub crawl links — safety gate', () => {
  // Tables whose rows can be safety-gated. Stated explicitly rather than
  // derived, so ADDING a gated table to hubLinks without adding it here is a
  // review question rather than a silent omission.
  const GATED = ['venues', 'events', 'hotels'];

  for (const table of GATED) {
    it(`${table} filter excludes safety_gated rows`, () => {
      const specs = hubFilters().filter((spec) => spec.table === table);
      expect(specs.length, `no hub spec for ${table}`).toBeGreaterThan(0);
      for (const { filter } of specs) expect(filter).toContain('safety_gated=eq.false');
    });
  }

  // What "indexable" MEANS, per table. Most entities carry a literal
  // seo_indexable column and the gate is that column. `news_sources` does not:
  // a podcast SHOW is indexable exactly when it has episodes, which is the same
  // predicate podcastShowDetail returns as its `indexable` and the same one
  // sitemap-podcasts.xml uses. Giving it a seo_indexable column would be a
  // second copy of episode_count>0 that can drift from the first.
  //
  // Stated as a MAP rather than a default, for the same reason GATED above is
  // stated explicitly: a new hub table with no entry FAILS, so its indexability
  // rule is a review question instead of a silent omission.
  const INDEXABLE_GATE: Record<string, string> = {
    venues: 'seo_indexable=eq.true',
    events: 'seo_indexable=eq.true',
    cities: 'seo_indexable=eq.true',
    countries: 'seo_indexable=eq.true',
    personalities: 'seo_indexable=eq.true',
    personality_public_profiles: 'seo_indexable=eq.true',
    hotels: 'seo_indexable=eq.true',
    unified_tags: 'seo_indexable=eq.true',
    milestones: 'seo_indexable=eq.true',
    queer_villages: 'seo_indexable=eq.true',
    geo_places: 'seo_indexable=eq.true',
    // guides and marketplace_listings have no seo_indexable column.
    guides: 'status=eq.published',
    observances: 'status=eq.published',
    marketplace_listings: 'content_rating=in.(sfw,suggestive)',
    marketplace_brands: 'seo_indexable=eq.true',
    organizations: 'seo_indexable=eq.true',
    news_articles: 'seo_indexable=eq.true',
    news_sources: 'episode_count=gt.0',
  };

  it("every hub filter carries its table's indexability gate", () => {
    const specs = hubFilters();
    expect(specs.length).toBeGreaterThanOrEqual(7);
    for (const { table, filter } of specs) {
      const gate = INDEXABLE_GATE[table];
      expect(gate, `no indexability gate declared for hub table '${table}'`).toBeTruthy();
      expect(filter, `${table} hub filter is missing its indexability gate`).toContain(gate);
    }
  });

  it('every order carries a deterministic tiebreaker', () => {
    // The ranking columns are coarse — venues.quality_score has 12 distinct
    // values over 23,664 rows with 648 tied at the top — so a hub emits 60 rows
    // drawn from a 648-row tie, and SQL guarantees no order within a tie.
    // Without `,slug.asc` the emitted set can reshuffle on a plan change, a
    // VACUUM or a score update, and rotating links mean the crawl graph never
    // settles and no page accumulates equity.
    const orders = [...hubLinksSrc.matchAll(/order: '([^']+)'/g)].map((m) => m[1]);
    expect(orders.length).toBeGreaterThanOrEqual(8);
    for (const o of orders) expect(o).toMatch(/,slug\.asc$/);
  });

  it('the gates still agree with the sitemap generators', () => {
    // Rule 2 of hubLinks.ts is that these are copied verbatim from the
    // already-reviewed sitemap gates. Without this the two silently diverge and
    // the crawler body starts advertising rows the sitemap refuses to list.
    const pairs: [string, string][] = [
      ['personality_public_profiles', 'functions/sitemap-personalities.xml.ts'],
      ['hotels', 'functions/sitemap-hotels.xml.ts'],
      ['news_sources', 'functions/sitemap-podcasts.xml.ts'],
      ['guides', 'functions/sitemap-guides.xml.ts'],
      ['marketplace_listings', 'functions/sitemap-marketplace.xml.ts'],
    ];
    for (const [table, file] of pairs) {
      const spec = hubFilters().find((spec) => spec.table === table);
      expect(spec, `no hub spec for ${table}`).toBeDefined();
      const hubFilter = spec!.filter;
      const sitemapFilters = filterLiterals(read(file));
      expect(
        sitemapFilters.some(
          (filter) =>
            filter === hubFilter ||
            (table === 'marketplace_listings' && hubFilter.startsWith(`${filter}&department=eq.`)),
        ),
        `${table}: hub filter "${hubFilter}" matches no publication gate in ${file}`,
      ).toBe(true);
    }
  });
  it('venue discovery shares the sitemap gate, with the SPA list closure rule added to the hub', () => {
    const hub = hubFilters().find((spec) => spec.table === 'venues');
    expect(hub).toBeDefined();
    expect(hubLinksSrc).toMatch(
      /table: 'venues',[\s\S]{0,160}?filter: publicVenueListDiscoveryFilter/,
    );
    for (const file of ['functions/sitemap-venues.xml.ts', 'functions/sitemap-spots.xml.ts']) {
      expect(read(file)).toMatch(
        /'venues',\s*'slug,updated_at',[\s\S]{0,400}?publicVenueDiscoveryFilter\(\) \+ part/,
      );
    }
    const sitemap = publicVenueDiscoveryFilter(FIXED_TIME);
    for (const clause of [
      'slug=not.is.null',
      'seo_indexable=eq.true',
      'safety_gated=eq.false',
      'duplicate_of_id=is.null',
      'review_status=neq.archived',
    ]) {
      expect(sitemap).toContain(clause);
    }
    expect(hub!.filter).toBe(sitemap + '&closed_at=is.null');
  });
});

describe('hub crawl links — rendering', () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock('../../../functions/_lib/sitemap');
  });

  async function load(rowsByTable: Record<string, Record<string, unknown>[]>) {
    const calls: { table: string; filter: string; order: string; limit: number }[] = [];
    vi.doMock('../../../functions/_lib/sitemap', () => ({
      fetchRows: async (
        _env: unknown,
        table: string,
        _select: string,
        filter: string,
        limit: number,
        order: string,
      ) => {
        calls.push({ table, filter, order, limit });
        return rowsByTable[table] ?? [];
      },
    }));
    const mod = await import('../../../functions/_lib/hubLinks');
    return { mod, calls };
  }

  it('renders detail links for a hub path', async () => {
    const { mod } = await load({
      venues: [
        { slug: 'bar-1-5', name: 'Bar 1' },
        { slug: 'sauna-x', name: 'Sauna X' },
      ],
    });
    const html = await mod.buildHubLinksHtml({} as never, '/venues');
    expect(html).toContain('href="/venues/bar-1-5"');
    expect(html).toContain('href="/venues/sauna-x"');
    expect(html).toContain('Bar 1');
    expect(html).toContain('data-prerendered="hub-links"');
  });

  it('returns nothing for a non-hub path', async () => {
    const { mod, calls } = await load({});
    expect(await mod.buildHubLinksHtml({} as never, '/about')).toBe('');
    // and issues no query at all
    expect(calls).toHaveLength(0);
  });

  it('emits no empty heading when the table returns nothing', async () => {
    const { mod } = await load({ venues: [] });
    expect(await mod.buildHubLinksHtml({} as never, '/venues')).toBe('');
  });

  it('escapes labels and skips rows missing a slug or name', async () => {
    const { mod } = await load({
      venues: [{ slug: 'a', name: 'Rosie & "Jim"' }, { slug: 'b' }, { name: 'no slug' }],
    });
    const html = await mod.buildHubLinksHtml({} as never, '/venues');
    expect(html).toContain('Rosie &amp; &quot;Jim&quot;');
    expect(html).not.toContain('Rosie & "Jim"');
    expect((html.match(/<li>/g) ?? []).length).toBe(1);
  });

  it('interpolates today into the events filter rather than leaving the token', async () => {
    const { mod, calls } = await load({ events: [{ slug: 'e', title: 'E' }] });
    await mod.buildHubLinksHtml({} as never, '/events');
    const eventsCall = calls.find((c) => c.table === 'events')!;
    expect(eventsCall.filter).not.toContain('__TODAY__');
    expect(eventsCall.filter).toMatch(/start_date=gte\.\d{4}-\d{2}-\d{2}/);
  });

  it('a failing query degrades to no block, never to a thrown page', async () => {
    vi.doMock('../../../functions/_lib/sitemap', () => ({
      fetchRows: async () => {
        throw new Error('supabase down');
      },
    }));
    const mod = await import('../../../functions/_lib/hubLinks');
    await expect(mod.buildHubLinksHtml({} as never, '/venues')).resolves.toBe('');
  });

  // This was one test, '/places links both cities and countries', and it was
  // the ONLY place in this file asserting either link kind. #4314 noindexed
  // /places (it is a client-side LocalizedRedirect to /travel, so it served copy
  // and a sitemap entry at a URL that bounces) but left its hubLinks entry
  // behind, so the test kept passing against a route no crawler should reach —
  // and when the orphan was removed, the city assertion went with it.
  //
  // Split per route, so each hub's links are asserted where they actually live
  // and neither can be lost by removing the other.
  it('/travel exposes researched destinations beyond the general shortlist with public gates', async () => {
    const { mod, calls } = await load({ cities: [{ slug: 'minneapolis', name: 'Minneapolis' }] });
    const html = await mod.buildHubLinksHtml({} as never, '/travel');
    expect(html).toContain('Researched destination introductions');
    expect(html).toContain('href="/city/minneapolis"');
    const researched = calls.find((call) =>
      call.filter.includes('field_provenance->description->>source'),
    );
    expect(researched).toMatchObject({ table: 'cities', limit: 100, order: 'name.asc,slug.asc' });
    expect(researched?.filter).toContain('seo_indexable=eq.true');
    expect(researched?.filter).toContain('duplicate_of_id=is.null');
    expect(researched?.filter).toContain('shell_status=not.in.(ghost,merged)');
    expect(researched?.filter).toContain(
      'field_provenance->description->>source=eq.editorial-primary-sources',
    );
  });

  it('/cities links cities', async () => {
    const { mod } = await load({ cities: [{ slug: 'berlin', name: 'Berlin' }] });
    const html = await mod.buildHubLinksHtml({} as never, '/cities');
    expect(html).toContain('href="/city/berlin"');
  });

  it('/tags/rights-by-country links countries', async () => {
    const { mod } = await load({ countries: [{ slug: 'germany', name: 'Germany' }] });
    const html = await mod.buildHubLinksHtml({} as never, '/tags/rights-by-country');
    expect(html).toContain('href="/country/germany"');
  });

  // The #4314 contract, which nothing asserted before: a route that redirects
  // must emit no block at all. Without this, re-adding a '/places' entry — the
  // orphan this change removed — would pass every other test in this file.
  it('/places emits no block, because it redirects and is noindexed', async () => {
    const { mod } = await load({
      cities: [{ slug: 'berlin', name: 'Berlin' }],
      countries: [{ slug: 'germany', name: 'Germany' }],
    });
    await expect(mod.buildHubLinksHtml({} as never, '/places')).resolves.toBe('');
  });
});
