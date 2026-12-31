import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveDetailRoute } from './detail';

const env = {
  SUPABASE_URL: 'https://synthetic.example',
  SUPABASE_SERVICE_ROLE_KEY: 'service-fixture',
  SUPABASE_ANON_KEY: 'public-fixture',
  ASSETS: { fetch: vi.fn(async () => new Response('test-build')) },
};

type EventFixture = {
  id: string;
  slug: string;
  title: string;
  parent_event_id: string | null;
  is_public: boolean;
  review_status: string | null;
  safety_gated: boolean;
  status: string;
  duplicate_of_id: string | null;
  start_date: string;
  date_status: string;
};
const event = (slug: string, fields: Partial<EventFixture> = {}): EventFixture => ({
  id: slug,
  slug,
  title: slug,
  parent_event_id: null,
  is_public: true,
  review_status: 'approved',
  safety_gated: false,
  status: 'active',
  duplicate_of_id: null,
  start_date: '2027-02-01T12:00:00Z',
  date_status: 'confirmed',
  ...fields,
});

function mockEvents(rows: EventFixture[]) {
  const related: URLSearchParams[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      expect(url.origin).toBe('https://synthetic.example');
      if (url.pathname === '/rest/v1/glossary_link_terms_public') return Response.json([]);
      expect(url.pathname).toBe('/rest/v1/events');
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer service-fixture');
      const q = url.searchParams;
      // Apply the filters actually sent to PostgREST. An unfiltered fixture
      // must not disappear just because the test expects it to be excluded.
      expect(q.getAll('is_public')).toContain('eq.true');
      let matching = rows.filter((row) => row.is_public);
      if (q.has('slug')) matching = matching.filter((row) => q.get('slug') === 'eq.' + row.slug);
      if (q.has('id')) matching = matching.filter((row) => q.get('id') === 'eq.' + row.id);
      if (q.has('parent_event_id'))
        matching = matching.filter(
          (row) => q.get('parent_event_id') === 'eq.' + row.parent_event_id,
        );
      if (q.get('duplicate_of_id') === 'is.null')
        matching = matching.filter((row) => row.duplicate_of_id === null);
      if (q.get('safety_gated') === 'is.false')
        matching = matching.filter((row) => row.safety_gated === false);
      if (q.get('status') === 'not.in.(cancelled,unconfirmed)')
        matching = matching.filter((row) => !['cancelled', 'unconfirmed'].includes(row.status));
      if (q.get('or') === '(review_status.is.null,review_status.neq.archived)')
        matching = matching.filter((row) => row.review_status !== 'archived');
      if (!q.has('slug')) related.push(q);
      return Response.json(matching.slice(0, Number(q.get('limit'))));
    }),
  );
  return related;
}

async function eventLd(slug: string): Promise<Record<string, unknown>> {
  const result = await resolveDetailRoute(env, '/events/' + slug);
  const json = result?.jsonLd.match(
    /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
  )?.[1];
  expect(json).toBeDefined();
  return JSON.parse(json!);
}

afterEach(() => vi.unstubAllGlobals());

describe('public event programme visibility', () => {
  it('keeps an editorially archived legacy child out of the parent JSON-LD', async () => {
    // The archive trigger now clears is_public on insert/update, but its
    // migration does not rewrite historical records. Model that legacy conflict.
    const related = mockEvents([
      event('parent'),
      event('legacy-archived', { parent_event_id: 'parent', review_status: 'archived' }),
      event('ordinary-archived', {
        parent_event_id: 'parent',
        review_status: 'archived',
        is_public: false,
      }),
      event('unpublic', { parent_event_id: 'parent', is_public: false }),
      event('gated', { parent_event_id: 'parent', safety_gated: true }),
      event('cancelled', { parent_event_id: 'parent', status: 'cancelled' }),
      event('unconfirmed', { parent_event_id: 'parent', status: 'unconfirmed' }),
      event('duplicate', { parent_event_id: 'parent', duplicate_of_id: 'published' }),
      event('published', { parent_event_id: 'parent' }),
      event('legacy-null-review', { parent_event_id: 'parent', review_status: null }),
    ]);
    const ld = await eventLd('parent');
    expect(ld.subEvent).toEqual(
      ['published', 'legacy-null-review'].map((slug) => ({
        '@type': 'Event',
        name: slug,
        url: 'https://queer.guide/events/' + slug,
        startDate: '2027-02-01T12:00:00Z',
      })),
    );
    expect(related).toHaveLength(1);
    expect(related[0].get('limit')).toBe('25');
  });

  it('does not name a legacy archived parent from a public child, but retains an ordinary parent', async () => {
    const related = mockEvents([
      event('archived-parent', { review_status: 'archived' }),
      event('public-parent'),
      event('child-of-archived', { parent_event_id: 'archived-parent' }),
      event('child-of-public', { parent_event_id: 'public-parent' }),
    ]);
    expect((await eventLd('child-of-archived')).superEvent).toBeUndefined();
    expect((await eventLd('child-of-public')).superEvent).toEqual({
      '@type': 'Event',
      name: 'public-parent',
      url: 'https://queer.guide/events/public-parent',
    });
    expect(related).toHaveLength(2);
    expect(related.every((q) => q.get('limit') === '1')).toBe(true);
  });
});
