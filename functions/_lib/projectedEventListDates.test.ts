import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveDetailRoute } from './detail';
import { formatExpectedMonth } from '../../src/lib/eventDatePrecision';

const { fetchRows, getGlossaryVocabulary } = vi.hoisted(() => ({
  fetchRows: vi.fn(),
  getGlossaryVocabulary: vi.fn(async () => []),
}));
vi.mock('./sitemap', () => ({ fetchRows }));
vi.mock('./glossaryVocabulary', () => ({ getGlossaryVocabulary }));

const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon' } as never;
const estimated = {
  title: 'Estimated event',
  slug: 'estimated-event',
  start_date: '2027-07-17T11:00:00+00:00',
  date_status: 'projected',
};
const confirmed = {
  title: 'Confirmed event',
  slug: 'confirmed-event',
  start_date: '2027-07-18T11:00:00+00:00',
  date_status: 'confirmed',
};
function projectRow(row: typeof estimated, select: string) {
  if (select.includes('date_status')) return row;
  const { date_status: _status, ...rest } = row;
  return rest;
}
const expected = `Expected ${formatExpectedMonth(estimated.start_date)}`;

afterEach(() => vi.clearAllMocks());

describe('projected dates on edge event lists', () => {
  it('city lists the projected month, but retains confirmed time markup and ordering', async () => {
    fetchRows.mockImplementation(async (_env, table, select) => {
      if (table === 'cities' && select.startsWith('id,name,slug'))
        return [{ id: 'city', name: 'City', slug: 'city', seo_indexable: true }];
      if (table === 'events') {
        return [estimated, confirmed].map((row) => projectRow(row, select));
      }
      return [];
    });
    const result = await resolveDetailRoute(env, '/city/city');
    expect(result?.body).toContain(
      `/events/estimated-event">Estimated event</a> — ${expected}</li>`,
    );
    expect(result?.body).not.toContain(estimated.start_date);
    expect(result?.body).not.toContain('2027-07-17');
    expect(result?.body).toContain(
      '/events/confirmed-event">Confirmed event</a> — <time datetime="2027-07-18T11:00:00+00:00">2027-07-18</time>',
    );
    expect(result!.body.indexOf('/events/estimated-event')).toBeLessThan(
      result!.body.indexOf('/events/confirmed-event'),
    );
  });

  it('observance lists the projected month while retaining confirmed dates and sort', async () => {
    fetchRows.mockImplementation(async (_env, table, select) => {
      if (table === 'observances') return [{ id: 'obs', name: 'Observance', slug: 'obs' }];
      if (table === 'rpc/observance_next_dates')
        return [{ starts: '2027-07-01', ends: '2027-07-31' }];
      if (table === 'event_observances') {
        return [confirmed, estimated].map((row) => ({ events: projectRow(row, select) }));
      }
      return [];
    });
    const result = await resolveDetailRoute(env, '/days/obs');
    expect(result?.body).toContain(
      `/events/estimated-event">Estimated event</a> — ${expected}</li>`,
    );
    expect(result?.body).not.toContain('2027-07-17');
    expect(result?.body).toContain(
      '/events/confirmed-event">Confirmed event</a> — 2027-07-18</li>',
    );
    expect(result!.body.indexOf('/events/estimated-event')).toBeLessThan(
      result!.body.indexOf('/events/confirmed-event'),
    );
  });

  it('parent JSON-LD preserves child links but omits projected startDate', async () => {
    fetchRows.mockImplementation(async (_env, table, select, filter) => {
      if (table !== 'events') return [];
      if (filter.includes('parent_event_id=eq.')) {
        return [estimated, confirmed].map((row) => projectRow(row, select));
      }
      return [
        {
          ...confirmed,
          start_date: '2027-07-16T11:00:00+00:00',
          id: 'parent',
          title: 'Parent',
          slug: 'parent',
          status: 'active',
        },
      ];
    });
    const result = await resolveDetailRoute(env, '/events/parent');
    expect(result?.jsonLd).toContain('"name":"Estimated event"');
    expect(result?.jsonLd).toContain('"url":"https://queer.guide/events/estimated-event"');
    expect(result?.jsonLd).not.toContain(estimated.start_date);
    expect(result?.jsonLd).not.toContain('2027-07-17');
    const block = JSON.parse(
      result!.jsonLd.slice(result!.jsonLd.indexOf('>') + 1, result!.jsonLd.indexOf('</script>')),
    );
    expect(block.subEvent).toEqual([
      {
        '@type': 'Event',
        name: estimated.title,
        url: 'https://queer.guide/events/estimated-event',
      },
      {
        '@type': 'Event',
        name: confirmed.title,
        url: 'https://queer.guide/events/confirmed-event',
        startDate: confirmed.start_date,
      },
    ]);
  });
});
