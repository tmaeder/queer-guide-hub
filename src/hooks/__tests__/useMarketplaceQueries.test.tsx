/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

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
    async rpc(fn: string, args?: unknown) {
      state.calls.push({ table: `rpc:${fn}`, chain: [{ method: 'rpc', args: [args] }] });
      return state.results.shift() ?? { data: null, error: null };
    },
  },
}));

import {
  useMarketplaceSubcategoryTiles,
  useMarketplaceListingsRelated,
  useMarketplaceSimilarListings,
  useMarketplaceFacets,
  useMarketplacePriceHistory,
} from '../useMarketplaceQueries';

function withResults(...r: MockResult[]) {
  state.results.push(...r);
}

beforeEach(() => {
  state.results.length = 0;
  state.calls.length = 0;
});

describe('useMarketplaceSubcategoryTiles', () => {
  // Hook moved from client-side aggregation to server-side
  // get_marketplace_subcategory_counts RPC. Mock returns pre-aggregated rows.
  it('rpc returns {slug,count} pre-aggregated; hook drops nullish + caps to 8', async () => {
    withResults({
      data: [
        { slug: 'art', count: 12 },
        { slug: 'fashion', count: 8 },
        { slug: 'jewelry', count: 5 },
        { slug: null, count: 99 },
      ],
      error: null,
    });

    const { result } = renderHook(() => useMarketplaceSubcategoryTiles());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data).toEqual([
      { slug: 'art', count: 12 },
      { slug: 'fashion', count: 8 },
      { slug: 'jewelry', count: 5 },
    ]);
  });

  it('returns [] on rpc error', async () => {
    withResults({ data: null, error: { message: 'fail' } });
    const { result } = renderHook(() => useMarketplaceSubcategoryTiles());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual([]);
  });
});

describe('useMarketplaceListingsRelated', () => {
  it('queries active listings with priority orders + limit', async () => {
    withResults({
      data: [
        { id: 'l1', title: 'Pin' },
        { id: 'l2', title: 'Tote' },
      ],
      error: null,
    });
    const { result } = renderHook(() => useMarketplaceListingsRelated(2));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data.map((l) => l.id)).toEqual(['l1', 'l2']);
    const call = state.calls[0];
    expect(call.table).toBe('marketplace_listings');
    const limit = call.chain.find((s) => s.method === 'limit');
    expect(limit?.args).toEqual([2]);
  });
});

describe('useMarketplaceSimilarListings', () => {
  it('returns [] when listing is null', async () => {
    const { result } = renderHook(() => useMarketplaceSimilarListings(null));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(state.calls).toHaveLength(0);
  });

  it('prefers category_id over category when both present', async () => {
    withResults({ data: [{ id: 'l2' }], error: null });
    const listing = { id: 'l1', category_id: 'cat-1', category: 'pins' } as never;
    renderHook(() => useMarketplaceSimilarListings(listing));
    await waitFor(() => expect(state.calls).toHaveLength(1));

    const eqs = state.calls[0].chain.filter((s) => s.method === 'eq');
    const cols = eqs.map((e) => (e.args as [string, unknown])[0]);
    expect(cols).toContain('category_id');
    expect(cols).not.toContain('category');
  });

  it('falls back to category when category_id is missing', async () => {
    withResults({ data: [], error: null });
    const listing = { id: 'l1', category_id: null, category: 'pins' } as never;
    renderHook(() => useMarketplaceSimilarListings(listing));
    await waitFor(() => expect(state.calls).toHaveLength(1));

    const eqs = state.calls[0].chain.filter((s) => s.method === 'eq');
    const cols = eqs.map((e) => (e.args as [string, unknown])[0]);
    expect(cols).toContain('category');
    expect(cols).not.toContain('category_id');
  });

  it('excludes the current listing via .neq', async () => {
    withResults({ data: [], error: null });
    renderHook(() => useMarketplaceSimilarListings({ id: 'l1', category: 'pins' } as never));
    await waitFor(() => expect(state.calls).toHaveLength(1));

    const neq = state.calls[0].chain.find((s) => s.method === 'neq');
    expect(neq?.args).toEqual(['id', 'l1']);
  });
});

describe('useMarketplaceFacets', () => {
  // Hook moved to server-side get_marketplace_facets RPC. RPC returns
  // pre-aggregated payload {total, by_category, by_subcategory, by_business_type}.
  it('decodes RPC payload into Maps + total', async () => {
    withResults({
      data: {
        total: 4,
        by_category: { art: 3, fashion: 1 },
        by_subcategory: { prints: 2, paintings: 1 },
        by_business_type: { individual: 2, business: 2 },
      },
      error: null,
    });

    const { result } = renderHook(() => useMarketplaceFacets({}));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data.total).toBe(4);
    expect(result.current.data.category.get('art')).toBe(3);
    expect(result.current.data.category.get('fashion')).toBe(1);
    expect(result.current.data.subcategory.get('prints')).toBe(2);
    expect(result.current.data.subcategory.get('paintings')).toBe(1);
    expect(result.current.data.business_type.get('individual')).toBe(2);
    expect(result.current.data.business_type.get('business')).toBe(2);
  });

  it('returns EMPTY_FACETS on rpc error', async () => {
    withResults({ data: null, error: { message: 'rls' } });
    const { result } = renderHook(() => useMarketplaceFacets({}));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data.total).toBe(0);
    expect(result.current.data.category.size).toBe(0);
  });

  it('passes scope params to the RPC call', async () => {
    withResults({ data: { total: 0 }, error: null });
    renderHook(() => useMarketplaceFacets({ category: 'art', businessType: 'business' }));
    await waitFor(() => expect(state.calls).toHaveLength(1));

    const call = state.calls[0];
    expect(call.table).toBe('rpc:get_marketplace_facets');
    const rpcArgs = call.chain[0].args[0] as Record<string, unknown>;
    expect(rpcArgs.p_category).toBe('art');
    expect(rpcArgs.p_business_type).toBe('business');
    expect(rpcArgs.p_subcategory).toBeNull();
  });
});

describe('useMarketplacePriceHistory', () => {
  it('queries native price in current currency and excludes foreign or unknown observations', async () => {
    withResults({
      data: [
        { observed_at: '2026-10-23', price: 91.8, currency: 'USD', price_usd: 91.8 },
        { observed_at: '2026-11-18', price: 40.9, currency: 'CHF', price_usd: 48.65 },
        { observed_at: '2026-12-01', price: null, currency: 'CHF' },
        { observed_at: '2026-12-02', price: 80, currency: null },
      ],
      error: null,
    });

    const { result } = renderHook(() => useMarketplacePriceHistory('l1', 'CHF', 30));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data).toEqual([
      { observed_at: '2026-11-18', price: 40.9, currency: 'CHF', price_usd: 48.65 },
    ]);
    expect(result.current.currency).toBe('CHF');
    const call = state.calls[0];
    expect(call.table).toBe('marketplace_price_history');
    expect(call.chain.find((s) => s.method === 'select')?.args).toEqual([
      'observed_at, price, currency',
    ]);
    expect(call.chain.filter((s) => s.method === 'eq').map((s) => s.args)).toEqual([
      ['listing_id', 'l1'],
      ['currency', 'CHF'],
    ]);
  });

  it('does not request unknown currency or retain previous currency/listing results', async () => {
    withResults({
      data: [{ observed_at: '2026-11-18', price: 40.9, currency: 'CHF' }],
      error: null,
    });
    const { result, rerender } = renderHook(
      ({ id, currency }: { id: string; currency: string | null }) =>
        useMarketplacePriceHistory(id, currency),
      { initialProps: { id: 'l1', currency: 'CHF' } as { id: string; currency: string | null } },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toHaveLength(1);
    rerender({ id: 'l2', currency: 'CHF' });
    expect(result.current.data).toEqual([]);
    await waitFor(() => expect(result.current.loading).toBe(false));
    rerender({ id: 'l2', currency: null });
    expect(result.current.currency).toBeNull();
    expect(result.current.data).toEqual([]);
    expect(state.calls).toHaveLength(2);
    await waitFor(() => expect(result.current.loading).toBe(false));
  });

  it('returns [] on error', async () => {
    withResults({ data: null, error: { message: 'fail' } });
    const { result } = renderHook(() => useMarketplacePriceHistory('l1', 'USD'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual([]);
  });
});
