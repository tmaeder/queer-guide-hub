import { describe, it, expect, vi, beforeEach } from 'vitest';

const { rpcMock, chain } = vi.hoisted(() => ({ rpcMock: vi.fn(), chain: vi.fn() }));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (name: string, args: Record<string, unknown>) => rpcMock(name, args),
    from: () => {
      const handler: ProxyHandler<object> = {
        get: (_t, p) =>
          p === 'data'
            ? []
            : p === 'error'
              ? null
              : p === 'count'
                ? 0
                : p === 'then'
                  ? undefined
                  : (...args: unknown[]) => {
                      chain(p, ...args);
                      return new Proxy(() => {}, handler);
                    },
        apply: () => new Proxy(() => {}, handler),
      };
      return new Proxy(() => {}, handler);
    },
  },
}));

vi.mock('@/utils/fetchWithRetry', () => ({
  queryWithRetry: (fn: () => Promise<unknown>) => fn(),
}));

import { fetchEventsPage } from '../useEvents';

describe('fetchEventsPage filters → search_events RPC', () => {
  it('includes public dates across all statuses and years for a directory search', async () => {
    await fetchEventsPage({ catalogue: true, search: 'Vernissage' });
    expect(chain).toHaveBeenCalledWith('eq', 'is_public', true);
    expect(chain).toHaveBeenCalledWith('ilike', 'title', '%Vernissage%');
    expect(chain).not.toHaveBeenCalledWith('eq', 'status', 'active');
    expect(chain).not.toHaveBeenCalledWith('eq', 'series_next', true);
    expect(chain).not.toHaveBeenCalledWith('lte', 'start_date', expect.anything());
    // Only the description lookup is limited to current events. It must keep
    // running ones, so it tests the end date, never the start date alone.
    const calls = chain.mock.calls;
    const lookup = calls.findIndex(([m, a]) => m === 'select' && a === 'id');
    const bounds = calls.flatMap(([m, a], i) =>
      m === 'or' && String(a).includes('end_date.gte') ? [i] : [],
    );
    expect(lookup).toBeGreaterThan(-1);
    expect(bounds).toHaveLength(1);
    expect(bounds[0]).toBeGreaterThan(lookup);
    expect(chain).not.toHaveBeenCalledWith('gte', 'start_date', expect.anything());
  });

  it.each([
    { search: 'screening' },
    { eventTypes: ['film'] },
    { tags: ['cinema'] },
    { venueIds: ['v1'] },
  ])(
    'reveals programme children for specific direct filters %j while retaining series collapse',
    async (filters) => {
      await fetchEventsPage(filters);
      expect(chain).toHaveBeenCalledWith('eq', 'series_next', true);
      expect(chain).not.toHaveBeenCalledWith('is', 'parent_event_id', null);
    },
  );

  it('keeps undifferentiated browse grouped by parent', async () => {
    await fetchEventsPage({ cities: ['Berlin'] });
    expect(chain).toHaveBeenCalledWith('is', 'parent_event_id', null);
  });

  beforeEach(() => {
    rpcMock.mockReset();
    chain.mockClear();
    rpcMock.mockResolvedValue({ data: [], error: null });
  });

  it('sends the raw city label (server normalizes via unaccent)', async () => {
    await fetchEventsPage({ city: 'Zurich' });
    expect(rpcMock).toHaveBeenCalledWith(
      'search_events',
      expect.objectContaining({ p_city: 'Zurich' }),
    );
  });

  it('passes ISO start/end for dateRange through unchanged', async () => {
    const dateRange = {
      start: '2026-05-21T22:00:00.000Z',
      end: '2026-05-29T21:59:59.999Z',
    };
    await fetchEventsPage({ dateRange });
    expect(rpcMock).toHaveBeenCalledWith(
      'search_events',
      expect.objectContaining({
        p_start: dateRange.start,
        p_end: dateRange.end,
      }),
    );
  });

  it('sends both city and date together', async () => {
    await fetchEventsPage({
      city: 'Zürich',
      dateRange: { start: 'a', end: 'b' },
    });
    expect(rpcMock).toHaveBeenCalledWith(
      'search_events',
      expect.objectContaining({ p_city: 'Zürich', p_start: 'a', p_end: 'b' }),
    );
  });

  it('sends stable city and country identities for namesake-safe retrieval', async () => {
    await fetchEventsPage({
      cityId: '00000000-0000-0000-0000-000000000001',
      city: 'Berlin',
      countryId: '00000000-0000-0000-0000-000000000002',
    });
    expect(rpcMock).toHaveBeenCalledWith(
      'search_events',
      expect.objectContaining({
        p_city_id: '00000000-0000-0000-0000-000000000001',
        p_city: 'Berlin',
        p_country_id: '00000000-0000-0000-0000-000000000002',
      }),
    );
  });

  it('surfaces RPC errors as a rejection (not silent empty)', async () => {
    rpcMock.mockResolvedValue({ data: null, error: new Error('rpc boom') });
    await expect(fetchEventsPage({ city: 'Zurich' })).rejects.toThrow(/rpc boom/);
  });

  it('empty result with no error stays empty (true empty)', async () => {
    rpcMock.mockResolvedValue({ data: [], error: null });
    const result = await fetchEventsPage({ city: 'Nowhere' });
    expect(result?.events).toEqual([]);
  });

  it('unwraps {total,event} rows into plain events', async () => {
    const event = { id: '1', title: 'Pride', city: 'Zürich', attendee_count: 0 };
    rpcMock.mockResolvedValue({ data: [{ total: 1, event }], error: null });
    const result = await fetchEventsPage({ city: 'Zurich' });
    expect(result?.events).toEqual([event]);
  });

  it('does NOT use RPC when only nearMe is set', async () => {
    // The client-query mock is an inert proxy; only the routing matters here.
    await fetchEventsPage({ nearMe: { lat: 47, lng: 8 } }).catch(() => {});
    expect(rpcMock).not.toHaveBeenCalled();
  });
});
