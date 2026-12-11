import { describe, it, expect, beforeEach, vi } from 'vitest';

type MockResult = { data: unknown; error: { message: string } | null };

const state = vi.hoisted(() => ({
  results: [] as MockResult[],
  calls: [] as Array<{ table: string; chain: Array<{ method: string; args: unknown[] }> }>,
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from(table: string) {
      const record = { table, chain: [] as Array<{ method: string; args: unknown[] }> };
      state.calls.push(record);
      const builder: unknown = new Proxy(
        {},
        {
          get(_t, prop: string) {
            if (prop === 'then') {
              return (onFulfilled: (v: MockResult) => unknown) => {
                const next = state.results.shift() ?? { data: [], error: null };
                return Promise.resolve(next).then(onFulfilled);
              };
            }
            return (...args: unknown[]) => {
              record.chain.push({ method: prop, args });
              return builder;
            };
          },
        },
      );
      return builder;
    },
  },
}));

import {
  fetchTripSuggestionCities,
  fetchTripMapVenues,
  fetchTripMapEvents,
} from '../useTripSuggestions';

function withResults(...r: MockResult[]) {
  state.results.push(...r);
}

beforeEach(() => {
  state.results.length = 0;
  state.calls.length = 0;
});

describe('fetchTripSuggestionCities', () => {
  it('returns [] for empty input without supabase call', async () => {
    expect(await fetchTripSuggestionCities([])).toEqual([]);
    expect(state.calls).toHaveLength(0);
  });

  it('queries cities with countries join filtered by id list', async () => {
    withResults({ data: [{ id: 'c1', name: 'Berlin' }], error: null });
    const r = await fetchTripSuggestionCities(['c1', 'c2']);
    expect(r[0].id).toBe('c1');

    const inCall = state.calls[0].chain.find((s) => s.method === 'in');
    expect(inCall?.args).toEqual(['id', ['c1', 'c2']]);
  });

  it('throws on error', async () => {
    withResults({ data: null, error: { message: 'rls' } });
    await expect(fetchTripSuggestionCities(['c1'])).rejects.toEqual({ message: 'rls' });
  });
});

describe('fetchTripMapVenues', () => {
  it('filters mapped venues and paginates without a 50-place cap', async () => {
    withResults({ data: [{ id: 'v1' }], error: null });
    await fetchTripMapVenues(['c1']);

    const call = state.calls[0];
    const notNulls = call.chain.filter((s) => s.method === 'not');
    expect(notNulls.map((n) => (n.args as [string, string, unknown])[0])).toEqual([
      'latitude',
      'longitude',
    ]);
    expect(call.chain.find((s) => s.method === 'range')?.args).toEqual([0, 999]);
  });
});

describe('fetchTripMapEvents', () => {
  it('includes ongoing events overlapping the trip date range', async () => {
    withResults({ data: [], error: null });
    await fetchTripMapEvents(['c1'], '2026-06-01', '2026-06-30');

    const call = state.calls[0];
    const overlap = call.chain.find((s) => s.method === 'or');
    const lte = call.chain.find((s) => s.method === 'lt');
    expect(overlap?.args).toEqual([
      'end_date.gte.2026-06-01,and(end_date.is.null,start_date.gte.2026-06-01)',
    ]);
    expect(lte?.args).toEqual(['start_date', '2026-07-01T00:00:00.000Z']);
  });

  it('omits gte/lte when dates not given', async () => {
    withResults({ data: [], error: null });
    await fetchTripMapEvents(['c1'], undefined, undefined);

    const call = state.calls[0];
    expect(call.chain.some((s) => s.method === 'gte')).toBe(false);
    expect(call.chain.some((s) => s.method === 'lt')).toBe(false);
  });

  it('returns [] for empty city list', async () => {
    expect(await fetchTripMapEvents([], undefined, undefined)).toEqual([]);
  });
});

it('loads venues beyond the API page boundary', async () => {
  const firstPage = Array.from({ length: 1000 }, (_, id) => ({ id: String(id) }));
  withResults({ data: firstPage, error: null }, { data: [{ id: 'last' }], error: null });
  expect(await fetchTripMapVenues(['c1'])).toHaveLength(1001);
  expect(state.calls[1].chain.find((step) => step.method === 'range')?.args).toEqual([1000, 1999]);
});
