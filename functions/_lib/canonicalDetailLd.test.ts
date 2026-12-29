/**
 * For these @types the edge JSON-LD block is canonical: the SPA skips its own
 * copy when one is present (EDGE_CANONICAL_TYPES in src/hooks/useMeta.ts). So
 * each edge block must carry every field the SPA block it replaces had.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveDetailRoute } from './detail';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon' } as never;
type Row = Record<string, unknown>;

afterEach(() => vi.unstubAllGlobals());

/** Bodies of the JSON-LD <script> blocks the edge builds (our own output, not HTML sanitising). */
function jsonLdBodies(html: string): string[] {
  const bodies: string[] = [];
  const lower = html.toLowerCase();
  let at = 0;
  for (;;) {
    const open = lower.indexOf('<script', at);
    if (open < 0) return bodies;
    const start = lower.indexOf('>', open) + 1;
    const end = lower.indexOf('</script', start);
    if (start <= 0 || end < 0) return bodies;
    bodies.push(html.slice(start, end));
    at = end + 1;
  }
}

async function edgeDetail(path: string, tables: Record<string, Row[]>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = new URL(url);
      if (u.pathname.includes('/rpc/')) return new Response('null', { status: 200 });
      const table = u.pathname.split('/').pop() ?? '';
      return new Response(JSON.stringify(tables[table] ?? []), { status: 200 });
    }),
  );
  return resolveDetailRoute(ENV, path);
}

async function edgeBlock(path: string, type: string, tables: Record<string, Row[]>) {
  const detail = await edgeDetail(path, tables);
  const blocks = jsonLdBodies(detail?.jsonLd ?? '')
    .map((b) => JSON.parse(b) as Row)
    .filter((b) => b['@type'] === type);
  expect(blocks).toHaveLength(1);
  return blocks[0];
}

describe('public event statuses', () => {
  it.each([
    ['Active', 'EventScheduled'],
    ['Cancelled', 'EventCancelled'],
    ['Postponed', 'EventPostponed'],
    ['Unconfirmed', undefined],
    ['Completed', undefined],
  ])('renders %s without misrepresenting the date', async (label, schemaStatus) => {
    const detail = await edgeDetail('/events/day', {
      events: [
        {
          title: 'Community Day',
          slug: 'day',
          start_date: '2020-01-01T18:00:00Z',
          status: label!.toLowerCase(),
          liveness_status: 'unknown',
          is_public: true,
          ticket_url: 'https://example.org/tickets',
        },
      ],
    });
    expect(detail?.body).toContain(`<p>${label}</p>`);
    const event = JSON.parse(jsonLdBodies(detail!.jsonLd)[0]);
    expect(event.eventStatus).toBe(schemaStatus ? `https://schema.org/${schemaStatus}` : undefined);
    if (label !== 'Active') expect(event.offers).toBeUndefined();
  });
});

describe('AgendaQ indexed schedule crawler output', () => {
  it('keeps the schedule indexable but never advertises a 2022–2027 continuous Event', async () => {
    const row = {
      id: 'le-belgica',
      title: 'Ouvert 18h-1h (3h jeudi/vendredi/samedi)',
      slug: 'le-belgica',
      start_date: '2022-11-02T17:00:00Z',
      end_date: '2027-07-01T01:00:00Z',
      timezone: 'Europe/Brussels',
      schedule_source: 'agendaq-raw',
      schedule_kind: 'recurrence',
      seo_indexable: true,
      safety_gated: false,
    };
    const detail = await edgeDetail('/events/le-belgica', { events: [row] });
    expect(detail?.indexable).toBe(true);
    expect(detail?.body).toContain('Multiple scheduled dates');
    expect(detail?.body).not.toContain('<time datetime=');
    expect(detail?.meta.description).not.toContain('2022-11-02');
    expect(detail?.jsonLd).toBe('');
    // Other source types remain ordinary event pages.
    const other = await edgeDetail('/events/le-belgica', {
      events: [{ ...row, schedule_source: 'organizer', schedule_kind: 'single' }],
    });
    expect(other?.body).toContain('<time datetime="2022-11-02T17:00:00Z">');
    expect(jsonLdBodies(other?.jsonLd ?? '').map((b) => JSON.parse(b))[0]).toMatchObject({
      '@type': 'Event',
      startDate: row.start_date,
      endDate: row.end_date,
    });
  });
});

describe('event crawler calendar labels', () => {
  it.each([
    {
      timezone: 'Pacific/Auckland',
      start: '2027-03-04T17:00:00Z',
      end: '2027-03-04T18:00:00Z',
      startLabel: '2027-03-05',
      endLabel: '2027-03-05',
    },
    {
      timezone: 'America/Chicago',
      start: '2027-08-07T02:00:00Z',
      end: '2027-08-07T04:00:00Z',
      startLabel: '2027-08-06',
      endLabel: '2027-08-06',
    },
    {
      timezone: 'America/Chicago',
      start: '2027-08-06T00:00:00Z',
      end: '2027-08-08T00:00:00Z',
      startLabel: '2027-08-06',
      endLabel: '2027-08-08',
    },
    {
      timezone: 'Invalid/Zone',
      start: '2027-03-04T17:00:00Z',
      end: '2027-03-04T18:00:00Z',
      startLabel: '2027-03-04',
      endLabel: '2027-03-04',
    },
  ])('uses calendar labels without changing timestamps: $timezone $start', async (fixture) => {
    const detail = await edgeDetail('/events/calendar-fixture', {
      events: [
        {
          title: 'Calendar Fixture',
          slug: 'calendar-fixture',
          start_date: fixture.start,
          end_date: fixture.end,
          timezone: fixture.timezone,
          safety_gated: false,
        },
      ],
    });
    expect(detail?.meta.description).toContain(`on ${fixture.startLabel}`);
    expect(detail?.body).toContain(
      `<time datetime="${fixture.start}">${fixture.startLabel}</time>`,
    );
    expect(detail?.body).toContain(`<time datetime="${fixture.end}">${fixture.endLabel}</time>`);
    const event = jsonLdBodies(detail?.jsonLd ?? '')
      .map((b) => JSON.parse(b) as Row)
      .find((b) => b['@type'] === 'Event');
    expect(event).toMatchObject({ startDate: fixture.start, endDate: fixture.end });
  });
});

describe('explicit event bound precision on crawler pages', () => {
  it('preserves UTC-midnight timed instant and venue-local calendar label', async () => {
    const start = '2027-02-14T00:00:00Z';
    const detail = await edgeDetail('/events/midnight-fixture', {
      events: [
        {
          title: 'Midnight Fixture',
          slug: 'midnight-fixture',
          start_date: start,
          end_date: null,
          timezone: 'America/Chicago',
          start_date_precision: 'minute',
          safety_gated: false,
        },
      ],
    });
    expect(detail?.body).toContain(`<time datetime="${start}">2027-02-13</time>`);
    const event = jsonLdBodies(detail?.jsonLd ?? '')
      .map((b) => JSON.parse(b) as Row)
      .find((b) => b['@type'] === 'Event');
    expect(event?.startDate).toBe(start);
  });

  it('keeps a timed start and date-only end independent, both visible and machine-readable', async () => {
    const start = '2027-02-14T02:00:00Z';
    const detail = await edgeDetail('/events/mixed-fixture', {
      events: [
        {
          title: 'Mixed Fixture',
          slug: 'mixed-fixture',
          start_date: start,
          end_date: '2027-02-14T00:00:00Z',
          timezone: 'America/Chicago',
          start_date_precision: 'minute',
          end_date_precision: 'day',
          safety_gated: false,
        },
      ],
    });
    expect(detail?.body).toContain(`<time datetime="${start}">2027-02-13</time>`);
    expect(detail?.body).toContain('<time datetime="2027-02-14">2027-02-14</time>');
    const event = jsonLdBodies(detail?.jsonLd ?? '')
      .map((b) => JSON.parse(b) as Row)
      .find((b) => b['@type'] === 'Event');
    expect(event).toMatchObject({ startDate: start, endDate: '2027-02-14' });
  });
});

describe('canonical Event offer inventory', () => {
  const ticket = 'https://tickets.example/event';
  const cases: { label: string; row: Row; offer?: Row }[] = [
    {
      label: 'price only with no ticket URL',
      row: { price_min: 30, currency: 'CHF', ticket_url: '' },
      offer: { '@type': 'Offer', price: 30, priceCurrency: 'CHF' },
    },
    {
      label: 'reachable ticket page without known inventory',
      row: { price_min: 30, currency: 'CHF', ticket_url: ticket, liveness_status: 'live' },
      offer: { '@type': 'Offer', url: ticket, price: 30, priceCurrency: 'CHF' },
    },
    {
      label: 'explicit sold out',
      row: { ticket_url: ticket, liveness_status: 'sold_out' },
      offer: { '@type': 'Offer', url: ticket, availability: 'https://schema.org/SoldOut' },
    },
    {
      label: 'free admission',
      row: { is_free: true, currency: 'EUR' },
      offer: { '@type': 'Offer', price: 0, priceCurrency: 'EUR' },
    },
    {
      label: 'missing currency',
      row: { price_min: 30, ticket_url: ticket },
      offer: { '@type': 'Offer', url: ticket },
    },
    {
      label: 'no offer data',
      row: { liveness_status: 'live' },
    },
  ];

  it.each(cases)('publishes only supported offer fields: $label', async ({ row, offer }) => {
    const ld = await edgeBlock('/events/offer-fixture', 'Event', {
      events: [
        {
          title: 'Offer Fixture',
          slug: 'offer-fixture',
          start_date: '2027-01-01T20:00:00Z',
          safety_gated: false,
          ...row,
        },
      ],
    });
    expect(ld.offers).toEqual(offer);
  });
});

describe('edge JSON-LD carries what the SPA block had', () => {
  it('Event (events): sameAs from social_links', async () => {
    const ld = await edgeBlock('/events/drag-night', 'Event', {
      events: [
        {
          id: 'e1',
          title: 'Drag Night',
          slug: 'drag-night',
          description: 'A night of drag.',
          start_date: '2026-12-01T20:00:00Z',
          end_date: '2026-12-02T02:00:00Z',
          city: 'Berlin',
          venue_name: 'SO36',
          images: ['https://img.example/e.jpg'],
          social_links: { instagram: 'https://www.instagram.com/dragnight' },
          safety_gated: false,
        },
      ],
    });
    expect(ld).toMatchObject({
      name: 'Drag Night',
      startDate: '2026-12-01T20:00:00Z',
      endDate: '2026-12-02T02:00:00Z',
      eventStatus: 'https://schema.org/EventScheduled',
      description: 'A night of drag.',
      image: 'https://img.example/e.jpg',
      location: { '@type': 'Place', name: 'SO36' },
    });
    expect(ld.sameAs).toEqual([expect.stringContaining('instagram.com/dragnight')]);
  });

  it('Event: confirmed dates with pending times do not invent midnight in canonical JSON-LD', async () => {
    const ld = await edgeBlock('/events/pride-2027', 'Event', {
      events: [
        {
          id: 'e1',
          title: 'Pride 2027',
          slug: 'pride-2027',
          start_date: '2027-07-24T00:00:00Z',
          end_date: '2027-07-25T00:00:00Z',
          start_date_precision: 'day',
          start_time_status: 'pending',
          date_status: 'confirmed',
          safety_gated: false,
        },
      ],
    });
    expect(ld.startDate).toBe('2027-07-24');
    expect(ld.endDate).toBe('2027-07-25');
  });

  it('Event (milestones): reduced-precision endDate and a structured address', async () => {
    const ld = await edgeBlock('/history/stonewall', 'Event', {
      milestones: [
        {
          title: 'Stonewall',
          slug: 'stonewall',
          description: 'The riots.',
          date: '1969-06-28',
          date_precision: 'day',
          date_end: '1969-07-03',
          date_end_precision: 'month',
          city_name: 'New York',
          country_name: 'United States',
          sources: [{ url: 'https://example.org/src', label: 'Source' }],
          safety_gated: false,
        },
      ],
    });
    expect(ld).toMatchObject({
      name: 'Stonewall',
      startDate: '1969-06-28',
      endDate: '1969-07',
      description: 'The riots.',
      location: {
        '@type': 'Place',
        address: {
          '@type': 'PostalAddress',
          addressLocality: 'New York',
          addressCountry: 'United States',
        },
      },
      sameAs: ['https://example.org/src'],
    });
  });

  it('NewsArticle: author cleaned the way the SPA cleans it', async () => {
    const ld = await edgeBlock('/news/a', 'NewsArticle', {
      news_articles: [
        {
          title: 'Headline',
          slug: 'a',
          author: '["Jane Doe"]',
          image_url: 'https://img.example/n.jpg',
          published_at: '2026-11-01T00:00:00Z',
        },
      ],
    });
    expect(ld).toMatchObject({
      headline: 'Headline',
      image: ['https://img.example/n.jpg'],
      datePublished: '2026-11-01T00:00:00Z',
      author: { '@type': 'Person', name: 'Jane Doe' },
      publisher: { '@type': 'Organization', name: 'Queer Guide', logo: { '@type': 'ImageObject' } },
      mainEntityOfPage: { '@type': 'WebPage', '@id': 'https://queer.guide/news/a' },
    });
  });

  it('NewsArticle: an unusable author is dropped, not emitted as an empty Person', async () => {
    const ld = await edgeBlock('/news/a', 'NewsArticle', {
      news_articles: [{ title: 'Headline', slug: 'a', author: 'null' }],
    });
    expect(ld.author).toBeUndefined();
  });

  it('Article (guides)', async () => {
    const ld = await edgeBlock('/guides/berlin', 'Article', {
      guides: [
        {
          title: 'Berlin',
          slug: 'berlin',
          dek: 'A guide.',
          published_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-02-01T00:00:00Z',
          safety_gated: false,
        },
      ],
    });
    expect(ld).toMatchObject({
      headline: 'Berlin',
      description: 'A guide.',
      datePublished: '2026-01-01T00:00:00Z',
      dateModified: '2026-02-01T00:00:00Z',
      author: { '@type': 'Organization', name: 'Queer Guide' },
    });
  });

  it('PodcastSeries', async () => {
    const ld = await edgeBlock('/podcasts/show', 'PodcastSeries', {
      news_sources: [
        {
          id: 's1',
          name: 'Show',
          slug: 'show',
          description: 'A show.',
          url: 'https://feeds.example/show.xml',
          website_url: 'https://show.example',
          artwork_url: 'https://img.example/s.jpg',
          episode_count: 3,
        },
      ],
    });
    expect(ld).toMatchObject({
      name: 'Show',
      description: 'A show.',
      url: 'https://queer.guide/podcasts/show',
      image: 'https://img.example/s.jpg',
      webFeed: 'https://feeds.example/show.xml',
      sameAs: 'https://show.example',
    });
  });

  it('DefinedTerm: inDefinedTermSet and citation', async () => {
    const ld = await edgeBlock('/tags/prep', 'DefinedTerm', {
      unified_tags: [
        {
          id: 't1',
          name: 'PrEP',
          slug: 'prep',
          description: 'HIV prevention.',
          wikipedia_url: 'https://en.wikipedia.org/wiki/PrEP',
          is_sensitive: false,
        },
      ],
      tag_sources: [
        {
          source_type: 'clinical_guideline',
          official_title: 'WHO PrEP guidance',
          source_url: 'https://who.example/prep',
        },
      ],
    });
    expect(ld).toMatchObject({
      name: 'PrEP',
      description: 'HIV prevention.',
      url: 'https://queer.guide/tags/prep',
      inDefinedTermSet: {
        '@type': 'DefinedTermSet',
        name: 'Queer Guide Glossary',
        url: 'https://queer.guide/tags',
      },
      sameAs: ['https://en.wikipedia.org/wiki/PrEP', 'https://who.example/prep'],
      citation: [{ '@type': 'CreativeWork', name: 'WHO PrEP guidance' }],
    });
  });
});

/** Regression: /events/gay8-festival-2027 and /events/purple-party-2027 after an edit in the CMS. */
describe('event text and position', () => {
  const page = (row: Row) => {
    const events = [{ id: 'e', slug: 'e', title: 'E', start_date: '2027-02-13T16:00:00Z', ...row }];
    return edgeDetail('/events/e', { events });
  };
  const eventLd = (jsonLd = '') => JSON.parse(jsonLdBodies(jsonLd)[0]) as Row;

  it.each([
    ['<p>Freedom Fest returns to Little Havana.</p><p>Free &amp; open.</p>', 'Freedom Fest'],
    ['<p>Purple Foundation presents <strong>Purple Odyssey</strong>.</p>', 'Purple Foundation'],
  ])('prints %s as plain text in the meta description and JSON-LD', async (description, start) => {
    const detail = await page({ description });
    for (const text of [detail?.meta.description, eventLd(detail?.jsonLd).description]) {
      expect(text).toMatch(new RegExp(`^${start}`));
      expect(text).not.toMatch(/<|&lt;|&amp;/);
    }
  });

  it('removes the tags before it shortens the text', async () => {
    const detail = await page({
      description: `<p><a href="${'x'.repeat(200)}">Tickets</a> now.</p>`,
    });
    expect(detail?.meta.description).toBe('Tickets now.');
  });

  it('does not publish the city midpoint as the position of the event', async () => {
    const at = { latitude: 25.7617, longitude: -80.1918 };
    const midpoint = await page({
      ...at,
      coordinate_provenance: { value: 25.7617, source: 'derived:city_centroid' },
    });
    expect((eventLd(midpoint?.jsonLd).location as Row).geo).toBeUndefined();
    const located = await page(at);
    expect((eventLd(located?.jsonLd).location as Row).geo).toMatchObject(at);
  });
});
