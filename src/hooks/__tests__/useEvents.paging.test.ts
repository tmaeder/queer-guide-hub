import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * The direct events query pages by fetching one row past the page instead of
 * asking PostgREST for an exact count. The count re-ran the whole upcoming
 * filter on every page (~0.8 s), and an unbounded call timed out against the
 * anon role's 3 s limit (PageSpeed, 2026-12-20: 500 on /venues and /events).
 */
const calls = vi.hoisted(() => ({
  select: [] as unknown[][],
  range: [] as unknown[][],
  rows: [] as unknown[],
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: [], error: null }),
    from: () => {
      const handler: ProxyHandler<object> = {
        get: (_t, prop) => {
          if (prop === 'then') {
            return (resolve: (v: unknown) => void) => resolve({ data: calls.rows, error: null });
          }
          return (...args: unknown[]) => {
            if (prop === 'select') calls.select.push(args);
            if (prop === 'range') calls.range.push(args);
            return new Proxy(() => {}, handler);
          };
        },
      };
      return new Proxy(() => {}, handler);
    },
  },
}));
vi.mock('@/utils/fetchWithRetry', () => ({
  queryWithRetry: (fn: () => Promise<unknown>) => fn(),
}));

import { fetchEventsPage } from '../useEvents';

const rows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `e${i}`,
    title: `Event ${i}`,
    start_date: new Date(Date.now() + (i + 1) * 3_600_000).toISOString(),
  }));

beforeEach(() => {
  calls.select = [];
  calls.range = [];
  calls.rows = [];
});

describe('fetchEventsPage direct query', () => {
  it('asks for no exact count and one row past the page', async () => {
    calls.rows = rows(25);
    const result = await fetchEventsPage({ sort: 'date-asc' }, { page: 2, pageSize: 24 });
    expect(calls.select[0][1]).toBeUndefined();
    expect(calls.range[0]).toEqual([24, 48]);
    expect(result?.hasMore).toBe(true);
    expect(result?.events).toHaveLength(24);
  });

  it('reports no next page when the extra row is absent', async () => {
    calls.rows = rows(10);
    const result = await fetchEventsPage({ sort: 'date-asc' }, { page: 1, pageSize: 24 });
    expect(result?.hasMore).toBe(false);
    expect(result?.events).toHaveLength(10);
  });
});
