import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isAdminOnlyClosedVenue } from '../../src/lib/venueClosureLabel';
import { publicVenueDiscoveryFilter, publicVenueListDiscoveryFilter } from './venueDiscovery';
import { onRequest as venues } from '../sitemap-venues.xml';
import { onRequest as spots } from '../sitemap-spots.xml';
import { buildHubLinksHtml } from './hubLinks';

const NOW = new Date('2026-12-28T12:00:00Z');
const PAST = '2026-12-01T00:00:00Z';
const FUTURE = '2027-01-01T00:00:00Z';
const env = {
  SUPABASE_URL: 'https://example.test',
  SUPABASE_SERVICE_ROLE_KEY: 'test',
  SUPABASE_ANON_KEY: 'anon',
  ASSETS: { fetch },
};
const row = (
  slug: string,
  status: string | null,
  closed: string | null,
  extra: Record<string, unknown> = {},
) => ({
  slug,
  name: slug,
  closure_status: status,
  closed_at: closed,
  review_status: 'approved',
  safety_gated: false,
  seo_indexable: true,
  duplicate_of_id: null,
  ...extra,
});
const fixtures = [
  row('healthy', 'open', null),
  row('archived', 'open', null, { review_status: 'archived' }),
  row('restricted', 'open', null, { safety_gated: true }),
  row('nonindexable', 'open', null, { seo_indexable: false }),
  row('duplicate', 'open', null, { duplicate_of_id: 'other' }),
  row('legacy-closed', null, PAST),
  row('open-past', 'open', PAST),
  row('unknown-ended', 'unknown', PAST),
  row('permanent', 'permanently_closed', null),
  row('relocated', 'relocated', PAST),
  row('renamed', 'renamed', null),
  row('demolished', 'demolished', null),
  row('temporary', 'temporarily_closed', PAST),
  row('presumed', 'presumed_closed', PAST),
  row('future-closure', 'open', FUTURE),
  row('unknown-open', 'unknown', null),
  row('legacy-open', null, null),
];
type Fixture = Record<string, unknown>;

// Evaluate the exact subset of PostgREST grammar used by the discovery
// filters. Unknown syntax is deliberately a test error, not a permissive mock.
function splitGroup(input: string): string[] {
  let depth = 0,
    start = 0;
  const parts: string[] = [];
  for (let i = 0; i < input.length; i++) {
    if (input[i] === '(') depth++;
    if (input[i] === ')') depth--;
    if (input[i] === ',' && depth === 0) {
      parts.push(input.slice(start, i));
      start = i + 1;
    }
  }
  if (depth !== 0) throw new Error('unbalanced PostgREST filter');
  parts.push(input.slice(start));
  return parts;
}

function matches(row: Fixture, expr: string): boolean {
  const group = /^(and|or)\((.*)\)$/.exec(expr);
  if (group) {
    const tests = splitGroup(group[2]).map((part) => matches(row, part));
    return group[1] === 'and' ? tests.every(Boolean) : tests.some(Boolean);
  }
  const m = /^(\w+)\.(is|not\.is|eq|neq|in|gt)\.(.+)$/.exec(expr);
  if (!m) throw new Error('unexpected PostgREST expression: ' + expr);
  const [, column, op, value] = m;
  const actual = row[column];
  switch (op) {
    case 'is':
      return value === 'null' && actual == null;
    case 'not.is':
      return value === 'null' && actual != null;
    case 'eq':
      return actual != null && String(actual) === value;
    case 'neq':
      return actual != null && String(actual) !== value;
    case 'in':
      return actual != null && value.slice(1, -1).split(',').includes(String(actual));
    case 'gt':
      return actual != null && new Date(String(actual)) > new Date(value);
    default:
      throw new Error('unknown PostgREST operator: ' + op);
  }
}

function filterRows(q: URLSearchParams) {
  const keys = [
    'slug',
    'seo_indexable',
    'safety_gated',
    'duplicate_of_id',
    'review_status',
    'or',
    'closed_at',
  ];
  return fixtures.filter((r) =>
    [...q.entries()]
      .filter(([k]) => keys.includes(k))
      .every(([k, v]) => matches(r, k === 'or' ? 'or' + v : k + '.' + v)),
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubGlobal('caches', {
    default: { match: async () => undefined, put: async () => undefined },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('public venue crawler discovery', () => {
  it('keeps the server filter in parity with the existing venue detail closure predicate', () => {
    const expected = fixtures.filter(
      (r) =>
        r.review_status !== 'archived' &&
        !r.safety_gated &&
        r.seo_indexable &&
        r.duplicate_of_id == null &&
        !isAdminOnlyClosedVenue(r),
    );
    const discovered = filterRows(new URLSearchParams(publicVenueDiscoveryFilter(NOW)));
    expect(discovered.map((r) => r.slug)).toEqual(expected.map((r) => r.slug));
    expect(discovered.map((r) => r.slug)).toEqual([
      'healthy',
      'temporary',
      'presumed',
      'future-closure',
      'unknown-open',
      'legacy-open',
    ]);
    expect(
      filterRows(new URLSearchParams(publicVenueListDiscoveryFilter(NOW))).map((r) => r.slug),
    ).toEqual(['healthy', 'unknown-open', 'legacy-open']);
  });

  it('sends gates before pagination on both sitemap routes and leaves organization branch alone', async () => {
    const requests: URL[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = new URL(url);
        requests.push(u);
        return new Response(
          JSON.stringify(
            u.pathname.endsWith('/venues')
              ? filterRows(u.searchParams)
              : [{ slug: 'public-org', description: 'X'.repeat(180) }],
          ),
        );
      }),
    );
    for (const [handler, pathname, switchOn] of [
      [venues, 'venues', false],
      [spots, 'spots', true],
    ] as const) {
      const response = await (handler as unknown as (ctx: unknown) => Promise<Response>)({
        request: new Request(`https://queer.guide/sitemap-${pathname}.xml?part=a`),
        env: { ...env, ...(switchOn ? { SPOTS_CANONICAL: '1' } : {}) },
        waitUntil: vi.fn(),
      });
      const xml = await response.text();
      for (const slug of [
        'healthy',
        'temporary',
        'presumed',
        'future-closure',
        'unknown-open',
        'legacy-open',
      ])
        expect(xml).toContain(`/${pathname}/${slug}<`);
      for (const slug of [
        'archived',
        'restricted',
        'nonindexable',
        'duplicate',
        'legacy-closed',
        'open-past',
        'unknown-ended',
        'permanent',
        'relocated',
        'renamed',
        'demolished',
      ])
        expect(xml).not.toContain(`/${pathname}/${slug}<`);
      if (switchOn) expect(xml).toContain('/spots/public-org<');
    }
    for (const u of requests.filter((u) => u.pathname.endsWith('/venues'))) {
      expect(u.searchParams.get('review_status')).toBe('neq.archived');
      expect(u.searchParams.get('or')).toBe(
        new URLSearchParams(publicVenueDiscoveryFilter(NOW)).get('or'),
      );
      expect(u.searchParams.get('id')).toBe('gte.a0000000-0000-0000-0000-000000000000');
      expect(u.searchParams.get('order')).toBe('id.asc');
    }
    const org = requests.find((u) => u.pathname.endsWith('/organizations'))!;
    expect(org.searchParams.get('review_status')).toBeNull();
    expect(org.searchParams.get('status')).toBe('eq.active');
    expect(org.searchParams.get('primary_venue_id')).toBe('is.null');
  });

  it('hub follows the SPA listing closure rule before its ranked limit', async () => {
    const requests: URL[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = new URL(url);
        requests.push(u);
        return new Response(JSON.stringify(filterRows(u.searchParams)));
      }),
    );
    const html = await buildHubLinksHtml(env, '/venues');
    for (const slug of ['healthy', 'unknown-open', 'legacy-open'])
      expect(html).toContain(`href="/venues/${slug}"`);
    for (const slug of [
      'archived',
      'restricted',
      'duplicate',
      'permanent',
      'temporary',
      'presumed',
      'future-closure',
    ])
      expect(html).not.toContain(`href="/venues/${slug}"`);
    expect(requests[0].searchParams.get('closed_at')).toBe('is.null');
    expect(requests[0].searchParams.get('limit')).toBe('60');
    expect(requests[0].searchParams.get('order')).toBe('quality_score.desc.nullslast,slug.asc');
  });
});
