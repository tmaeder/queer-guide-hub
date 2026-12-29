import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook as rtlRenderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// useSearch calls the Meilisearch proxy directly via `fetch`. Mock the global
// so tests don't hit the live worker (was mocking @/utils/fetchWithRetry which
// the hook no longer uses — every deploy failed on stale expectations).
vi.mock('@/lib/publicEventSearch', () => ({
  publicEventTitles: vi.fn(async () => ({ hits: [], total: 0 })),
}));
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

import { useSearch, sanitiseHits } from '../useSearch';

// useSearch is a TanStack query: give each hook its own client.
const renderHookWithProps = <P, T>(cb: (p: P) => T, initial: P) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return rtlRenderHook(cb, {
    initialProps: initial,
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });
};
const renderHook = <T,>(cb: () => T) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return rtlRenderHook(cb, {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });
};

function okJson(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

describe('useSearch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should start with empty results', () => {
    const { result } = renderHook(() => useSearch(''));
    expect(result.current.results).toEqual([]);
    expect(result.current.loading).toBe(false);
  });

  it('should return results after debounce', async () => {
    const hits = [{ objectID: '1', title: 'Bar', type: 'venue' }];
    mockFetch.mockResolvedValue(okJson({ hits, suggestions: [] }));
    const { result } = renderHook(() => useSearch('bar'));
    await waitFor(() => expect(result.current.results).toHaveLength(1), { timeout: 2000 });
  });

  it('sends date filters when browsing without a keyword', async () => {
    const from = new Date('2026-11-01T00:00:00Z');
    const to = new Date('2026-11-30T00:00:00Z');
    mockFetch.mockResolvedValue(okJson({ hits: [] }));
    renderHook(() => useSearch('', { types: ['event'], dateRange: [from, to] }));

    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toMatchObject({
      query: '',
      filters: { types: ['event'], date_from: from.toISOString(), date_to: to.toISOString() },
    });
  });

  it('fetches pending facet counts separately, without re-requesting the results', async () => {
    const hits = [{ objectID: '1', title: 'Bar', type: 'venue' }];
    mockFetch.mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      return body.facetsOnly
        ? okJson({ facetDistribution: { type: { venue: 7 } }, facetsOnly: true })
        : okJson({ hits, facetDistribution: {}, facetsPending: true });
    });
    const { result } = renderHook(() => useSearch('bar'));
    await waitFor(() => expect(result.current.facets).toEqual({ type: { venue: 7 } }), {
      timeout: 2000,
    });
    const bodies = mockFetch.mock.calls.map((c) => JSON.parse(c[1].body));
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toMatchObject({ query: 'bar', facetsOnly: true });
    expect(bodies[0].facetsOnly).toBeUndefined();
    expect(result.current.results).toHaveLength(1);
  });

  it('does not issue a facet follow-up when the counts came inline', async () => {
    mockFetch.mockResolvedValue(
      okJson({
        hits: [{ objectID: '1', title: 'Bar', type: 'venue' }],
        facetDistribution: { type: { venue: 1 } },
      }),
    );
    const { result } = renderHook(() => useSearch('bar'));
    await waitFor(() => expect(result.current.facets).toEqual({ type: { venue: 1 } }), {
      timeout: 2000,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('should handle search error gracefully', async () => {
    // Hook retries 3× with exponential backoff (1s/2s/4s). Fail every attempt
    // so we hit the error branch promptly.
    mockFetch.mockRejectedValue(new Error('timeout'));
    const { result } = renderHook(() => useSearch('fail'));
    await waitFor(() => expect(mockFetch).toHaveBeenCalled(), { timeout: 2000 });
    await waitFor(() => expect(result.current.loading).toBe(false), { timeout: 10000 });
    expect(result.current.results).toEqual([]);
  }, 15000);

  it('should not search for empty query', () => {
    renderHook(() => useSearch(''));
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('should return suggestions', async () => {
    const suggestions = [{ objectID: '2', title: 'Suggested', type: 'event' }];
    mockFetch.mockResolvedValue(okJson({ hits: [], suggestions }));
    const { result } = renderHook(() => useSearch('test'));
    await waitFor(() => expect(result.current.suggestions).toHaveLength(1), { timeout: 2000 });
  });

  // P2-8: queries shorter than MIN_QUERY_LEN must not hit the network.
  it('does not call fetch for single-character queries and exposes tooShort', async () => {
    const { result } = renderHook(() => useSearch('a'));
    await waitFor(() => expect(result.current.tooShort).toBe(true), { timeout: 1000 });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(result.current.results).toEqual([]);
  });

  // P0-1 / P0-3 / P1-5: post-process worker hits before exposing them.
  it('drops blank-title hits, dedupes by objectID, post-filters by category, sanitises facets', async () => {
    const hits = [
      { objectID: '1', title: 'Bar Berlin', type: 'venue', category: 'Bar' },
      { objectID: '1', title: 'Bar Berlin (dup)', type: 'venue', category: 'Bar' },
      { objectID: '2', title: '', type: 'venue', category: 'Bar' }, // blank → drop
      { objectID: '3', title: 'Restaurant', type: 'venue', category: 'Restaurant' }, // wrong cat → drop
    ];
    mockFetch.mockResolvedValue(
      okJson({
        hits,
        suggestions: [],
        totalHits: 4,
        facetDistribution: {
          category: { Bar: 2, undefined: 5, '': 3 },
        },
      }),
    );
    const { result } = renderHook(() => useSearch('berlin', { categories: ['Bar'] }));
    await waitFor(() => expect(result.current.results).toHaveLength(1), { timeout: 2000 });
    expect(result.current.results[0].objectID).toBe('1');
    // facet keys must never include literal "undefined" or "" — they collapse to "Other".
    const cats = result.current.facets.category || {};
    expect(Object.keys(cats)).not.toContain('undefined');
    expect(Object.keys(cats)).not.toContain('');
    expect(cats.Other).toBe(8);
  });

  it('normalises the worker array-shape facet distribution into {value: count}', async () => {
    // The live search-proxy emits each facet as an ordered array (reorderFacets),
    // NOT a {value:count} object — the panel reads it as an object, so normalise.
    mockFetch.mockResolvedValue(
      okJson({
        hits: [{ objectID: '1', title: 'Leather Bar', type: 'venue' }],
        suggestions: [],
        totalHits: 1,
        facetDistribution: {
          tags: [
            { value: 'gay-bar', count: 1325 },
            { value: 'leather', count: 42 },
          ],
        },
      }),
    );
    const { result } = renderHook(() => useSearch('bar', {}));
    await waitFor(() => expect(result.current.results).toHaveLength(1), { timeout: 2000 });
    expect(result.current.facets.tags).toEqual({ 'gay-bar': 1325, leather: 42 });
  });

  // The worker's filters.types enum is the singular entity type (venue, event,
  // …) which equals our scope id — send ids verbatim, NOT plural index keys
  // (the worker rejects "venues"/"personalities" as invalid_enum).
  it('sends singular entity-type ids to the worker', async () => {
    mockFetch.mockResolvedValue(okJson({ hits: [], suggestions: [] }));
    renderHook(() => useSearch('berlin', { types: ['venue', 'personality'] }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalled(), { timeout: 2000 });
    const body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string);
    expect(body.filters.types).toEqual(['venue', 'personality']);
  });

  // P0-4: page param must be threaded into the request body.
  it('forwards 1-indexed page to the worker', async () => {
    mockFetch.mockResolvedValue(okJson({ hits: [], suggestions: [] }));
    renderHook(() => useSearch('berlin', {}, 3));
    await waitFor(() => expect(mockFetch).toHaveBeenCalled(), { timeout: 2000 });
    const body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string);
    expect(body.page).toBe(3);
  });
});

describe('useSearch request ordering', () => {
  // The old effect had no cancellation: a slow response for an earlier query
  // could land after, and overwrite, the newer query's results.
  it('keeps the newest query when an older response resolves last', async () => {
    let releaseOld: (r: Response) => void = () => {};
    mockFetch.mockImplementation((_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      if (body.query === 'old') return new Promise<Response>((r) => (releaseOld = r));
      return Promise.resolve(okJson({ hits: [{ objectID: 'n', title: 'New', type: 'venue' }] }));
    });
    const { result, rerender } = renderHookWithProps<string, ReturnType<typeof useSearch>>(
      (q) => useSearch(q),
      'old',
    );
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1), { timeout: 2000 });
    rerender('new');
    await waitFor(() => expect(result.current.results[0]?.title).toBe('New'), { timeout: 2000 });
    releaseOld(okJson({ hits: [{ objectID: 'o', title: 'Old', type: 'venue' }] }));
    await new Promise((r) => setTimeout(r, 50));
    expect(result.current.results[0]?.title).toBe('New');
  });
});

describe('sanitiseHits', () => {
  it('returns [] for null/empty input', () => {
    expect(sanitiseHits(undefined, {})).toEqual([]);
    expect(sanitiseHits([], {})).toEqual([]);
  });

  it('drops hits without an objectID', () => {
    const hits = [{ objectID: '', title: 'X', type: 'venue' }];
    expect(sanitiseHits(hits as never, {})).toEqual([]);
  });
});
