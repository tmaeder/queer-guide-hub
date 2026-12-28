/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';

const fixtures = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  searchRequests: [] as {
    fn: string;
    pattern: string;
    options: { get?: boolean; head?: boolean; count?: string };
    scope?: string;
    range?: [number, number];
    limit?: number;
  }[],
  scopedQueries: [] as { head: boolean; scope: string }[],
  venueConfig: {
    id: 'venues',
    tableName: 'venues',
    primaryKey: 'id',
    titleField: 'name',
    descriptionField: 'description',
    label: { singular: 'Venue', plural: 'Venues' },
    color: '#000',
    fields: [],
    listScope: undefined as string | undefined,
    listSearchRpc: undefined as string | undefined,
  },
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (
      fn: string,
      args: { p_pattern: string },
      options: (typeof fixtures.searchRequests)[number]['options'],
    ) => {
      const request: (typeof fixtures.searchRequests)[number] = {
        fn,
        pattern: args.p_pattern,
        options,
      };
      const chain = {
        select: () => chain,
        order: () => chain,
        or: (scope: string) => {
          request.scope = scope;
          return chain;
        },
        limit: (limit: number) => {
          request.limit = limit;
          return chain;
        },
        range: (from: number, to: number) => {
          request.range = [from, to];
          return chain;
        },
        then: (resolve: (value: unknown) => void) => {
          fixtures.searchRequests.push(request);
          resolve({ data: [], error: null, count: 42 });
        },
      };
      return chain;
    },
    from: () => {
      let allTypes = false;
      const chain: Record<string, unknown> = {};
      let head = false;
      chain.select = (_fields: string, options?: { head?: boolean }) => {
        head = Boolean(options?.head);
        return chain;
      };
      chain.or = (scope: string) => {
        fixtures.scopedQueries.push({ head, scope });
        return chain;
      };
      chain.eq = () => chain;
      chain.order = () => chain;
      chain.range = () => chain;
      chain.limit = () => {
        allTypes = true;
        return chain;
      };
      chain.then = (resolve: (value: unknown) => void) =>
        resolve({
          data: allTypes ? fixtures.rows : [],
          error: null,
          count: allTypes ? fixtures.rows.length : 0,
        });
      return chain;
    },
  },
}));
vi.mock('@/config/contentTypeRegistry', () => {
  const events = {
    ...fixtures.venueConfig,
    id: 'events',
    tableName: 'events',
    lifecycle: { archive: { column: 'status', value: 'cancelled' } },
  };
  return {
    getContentType: (id: string) => {
      if (id === 'events') return events;
      return id === 'venues' ? fixtures.venueConfig : null;
    },
    getContentTypeIds: () => ['venues'],
  };
});

import { useContentListController } from '../useContentListController';

function wrapper({ children }: { children: ReactNode }) {
  return <MemoryRouter>{children}</MemoryRouter>;
}

describe('useContentListController', () => {
  beforeEach(() => {
    fixtures.rows = [];
    fixtures.venueConfig.listScope = undefined;
    fixtures.scopedQueries = [];
    fixtures.venueConfig.listSearchRpc = undefined;
    fixtures.searchRequests = [];
  });

  it('includes cancelled events by default and still supports Live only', async () => {
    const { result } = renderHook(() => useContentListController({ contentTypeId: 'events' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.archivedView).toBe('all');
    expect(fixtures.scopedQueries).toEqual([]);

    act(() => result.current.setArchivedView('live'));
    const scope = 'status.is.null,status.neq.cancelled';
    await waitFor(() =>
      expect(fixtures.scopedQueries).toEqual(
        expect.arrayContaining([
          { head: false, scope },
          { head: true, scope },
        ]),
      ),
    );
  });

  it('restricts both displayed records and total count to the collection', async () => {
    fixtures.venueConfig.listScope = 'event_type.eq.tour';
    const { result } = renderHook(() => useContentListController({ contentTypeId: 'venues' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.archivedView).toBe('live');
    expect(fixtures.scopedQueries).toEqual(
      expect.arrayContaining([
        { head: false, scope: 'event_type.eq.tour' },
        { head: true, scope: 'event_type.eq.tour' },
      ]),
    );
  });
  it('uses the same staff title pattern and scope for result pages and exact counts', async () => {
    fixtures.venueConfig.listScope = 'event_type.eq.tour';
    fixtures.venueConfig.listSearchRpc = 'admin_search_news_articles';
    const { result } = renderHook(() => useContentListController({ contentTypeId: 'venues' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fixtures.searchRequests).toHaveLength(0);

    act(() => result.current.setSearch('Rare*banner'));
    await waitFor(() => expect(result.current.totalCount).toBe(42));
    expect(fixtures.searchRequests).toHaveLength(2);
    const [count, page] = fixtures.searchRequests;
    expect(count).toEqual({
      fn: 'admin_search_news_articles',
      pattern: '%Rare%banner%',
      options: { head: true, count: 'exact' },
      scope: 'event_type.eq.tour',
      limit: 0,
    });
    expect(page).toMatchObject({
      fn: count.fn,
      pattern: count.pattern,
      options: { get: true },
      scope: count.scope,
      range: [0, result.current.rowsPerPage - 1],
    });
  });

  it('loads initial state without a query error', async () => {
    const { result } = renderHook(() => useContentListController({ contentTypeId: 'venues' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.loadError).toBeNull();
  });

  it('keeps raw source values in the all-content list for inline editing', async () => {
    fixtures.rows = [
      {
        id: 'venue-1',
        name: 'The Existing Name',
        description: 'Already published copy',
        review_status: 'approved',
        updated_at: '2026-10-01T10:00:00Z',
      },
    ];

    const { result } = renderHook(() => useContentListController({}), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0]).toMatchObject({
      id: 'venue-1',
      title: 'The Existing Name',
      raw: fixtures.rows[0],
    });
  });
});
