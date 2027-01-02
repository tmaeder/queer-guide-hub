// @vitest-environment jsdom
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
const fixtures = vi.hoisted(() => ({
  queries: [] as {
    table: string;
    select: string;
    head: boolean;
    exact?: string;
    ids?: unknown[];
    scoped: string[];
    equality?: [string, unknown];
  }[],
  pendingCount: null as Promise<unknown> | null,
  config: {
    id: 'cities',
    tableName: 'cities',
    primaryKey: 'id',
    titleField: 'name',
    fields: [],
    label: { singular: 'City', plural: 'Cities' },
    color: '#000',
    listSelect: '*,countries(name),venues(count),events(count)',
    listCountsAfterPagination: true,
    listEmbedScopes: [
      {
        embed: 'venues',
        venueCountForeignKey: undefined as undefined | 'city_id' | 'queer_village_id',
        type: {
          merge: { column: 'duplicate_of_id' },
          lifecycle: { archive: { column: 'review_status', value: 'archived' } },
        },
      },
      {
        embed: 'events',
        type: {
          merge: { column: 'duplicate_of_id' },
          lifecycle: { archive: { column: 'status', value: 'cancelled' } },
        },
      },
    ],
  },
}));
vi.mock('@/config/contentTypeRegistry', () => ({
  getContentType: () => fixtures.config,
  getContentTypeIds: () => ['cities'],
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      const record = {
        table,
        exact: undefined as string | undefined,
        equality: undefined as [string, unknown] | undefined,
        select: '',
        head: false,
        ids: undefined as unknown[] | undefined,
        scoped: [] as string[],
      };
      fixtures.queries.push(record);
      const q: Record<string, unknown> = {};
      for (const name of ['order', 'range', 'limit']) q[name] = () => q;
      q.eq = (column: string, value: unknown) => {
        record.equality = [column, value];
        return q;
      };
      q.select = (columns: string, options?: { head?: boolean; count?: string }) => {
        record.select = columns;
        record.head = options?.head ?? false;
        record.exact = options?.count;
        return q;
      };
      q.in = (_column: string, ids: unknown[]) => {
        record.ids = ids;
        return q;
      };
      q.is = (column: string) => {
        record.scoped.push(column);
        return q;
      };
      q.or = (_value: string, options?: { referencedTable: string }) => {
        if (options) record.scoped.push(options.referencedTable);
        else if (record.table === 'venues') record.scoped.push(_value);
        return q;
      };
      q.then = (resolve: (result: unknown) => void) => {
        if (record.table === 'venues' && record.head)
          return resolve({
            data: null,
            count: record.equality?.[1] === 'c1' ? 1242 : 0,
            error: null,
          });
        if (record.head && fixtures.pendingCount) return fixtures.pendingCount.then(resolve);
        const embed = record.select.includes('venues(count)')
          ? 'venues'
          : record.select.includes('events(count)')
            ? 'events'
            : null;
        return resolve({
          data: embed
            ? (record.ids ?? ['c1', 'c2']).map((id) => ({
                id,
                ...(record.ids ? {} : { name: id === 'c1' ? 'One' : 'Two' }),
                [embed]: [{ count: embed === 'venues' ? 7 : 9 }],
              }))
            : [
                { id: 'c1', name: 'One' },
                { id: 'c2', name: 'Two' },
              ],
          count: 17000,
          error: null,
        });
      };
      return q;
    },
  },
}));
import { useContentListController } from '../useContentListController';
function wrapper({ children }: { children: ReactNode }) {
  return <MemoryRouter>{children}</MemoryRouter>;
}
describe('page-scoped embedded counts', () => {
  beforeEach(() => {
    fixtures.queries.length = 0;
    fixtures.pendingCount = null;
    fixtures.config.listEmbedScopes[0].venueCountForeignKey = undefined;
    fixtures.config.listCountsAfterPagination = true;
  });
  it('shows records before a slow exact total finishes', async () => {
    let finish!: (value: unknown) => void;
    fixtures.pendingCount = new Promise((resolve) => {
      finish = resolve;
    });
    const { result } = renderHook(() => useContentListController({ contentTypeId: 'cities' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items).toHaveLength(2);
    expect(result.current.countLoading).toBe(true);
    await act(async () => {
      finish({ data: null, count: 17000, error: null });
    });
    await waitFor(() => expect(result.current.countLoading).toBe(false));
    expect(result.current.totalCount).toBe(17000);
  });
  it('ignores a stale total after a newer page request finishes', async () => {
    let finish!: (value: unknown) => void;
    fixtures.pendingCount = new Promise((resolve) => {
      finish = resolve;
    });
    const { result } = renderHook(() => useContentListController({ contentTypeId: 'cities' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    fixtures.pendingCount = null;
    act(() => result.current.setPage(1));
    await waitFor(() => expect(result.current.totalCount).toBe(17000));
    await act(async () => {
      finish({ data: null, count: 5, error: null });
    });
    expect(result.current.totalCount).toBe(17000);
  });
  it('reuses an exact total while paging and refreshes it after an explicit reload', async () => {
    const { result } = renderHook(() => useContentListController({ contentTypeId: 'cities' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.setPage(1));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fixtures.queries.filter((query) => query.head)).toHaveLength(1);
    await act(async () => {
      await result.current.loadItems();
    });
    expect(fixtures.queries.filter((query) => query.head)).toHaveLength(2);
  });
  it('uses exact HEAD counts only for the known venue FK, and preserves event embeds', async () => {
    fixtures.config.listEmbedScopes[0].venueCountForeignKey = 'city_id';
    const { result } = renderHook(() => useContentListController({ contentTypeId: 'cities' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items.map((item) => item.raw)).toEqual([
      { id: 'c1', name: 'One', venues: [{ count: 1242 }], events: [{ count: 9 }] },
      { id: 'c2', name: 'Two', venues: [{ count: 0 }], events: [{ count: 9 }] },
    ]);
    const counts = fixtures.queries.filter((query) => query.table === 'venues');
    expect(counts).toHaveLength(2);
    for (const count of counts) {
      expect(count.select).toBe('id');
      expect(count.head).toBe(true);
      expect(count.exact).toBe('exact');
      expect(count.scoped.slice().sort()).toEqual([
        'duplicate_of_id',
        'review_status.is.null,review_status.neq.archived',
      ]);
    }
    expect(counts.map((query) => query.equality)).toEqual([
      ['city_id', 'c1'],
      ['city_id', 'c2'],
    ]);
    expect(fixtures.queries.some((query) => query.select.includes('venues(count)'))).toBe(false);
    expect(fixtures.queries.some((query) => query.select.includes('events(count)'))).toBe(true);
  });
  it('skips venue queries in the gallery and restores counts in the table', async () => {
    fixtures.config.listEmbedScopes[0].venueCountForeignKey = 'queer_village_id';
    const { result } = renderHook(() => useContentListController({ contentTypeId: 'cities' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    fixtures.queries.length = 0;
    act(() => result.current.setView('gallery'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items).toHaveLength(2);
    expect(fixtures.queries.some((query) => query.table === 'venues')).toBe(false);
    act(() => result.current.setView('table'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fixtures.queries.filter((query) => query.table === 'venues')).toHaveLength(2);
  });
  it('keeps village event counts embedded while venue counts use the village FK', async () => {
    fixtures.config.listCountsAfterPagination = false;
    fixtures.config.listEmbedScopes[0].venueCountForeignKey = 'queer_village_id';
    const { result } = renderHook(() => useContentListController({ contentTypeId: 'cities' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items.map((item) => item.raw)).toEqual([
      { id: 'c1', name: 'One', venues: [{ count: 1242 }], events: [{ count: 9 }] },
      { id: 'c2', name: 'Two', venues: [{ count: 0 }], events: [{ count: 9 }] },
    ]);
    const counts = fixtures.queries.filter((query) => query.table === 'venues');
    expect(counts.map((query) => query.equality)).toEqual([
      ['queer_village_id', 'c1'],
      ['queer_village_id', 'c2'],
    ]);
    expect(
      fixtures.queries
        .filter((query) => query.table !== 'venues' && !query.head)
        .map((query) => query.select),
    ).toEqual(['*,countries(name),events(count)']);
  });
  it('loads the page first and preserves scoped venue/event counts by ID', async () => {
    const { result } = renderHook(() => useContentListController({ contentTypeId: 'cities' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.totalCount).toBe(17000);
    expect(result.current.items.map((item) => item.raw)).toEqual([
      { id: 'c1', name: 'One', venues: [{ count: 7 }], events: [{ count: 9 }] },
      { id: 'c2', name: 'Two', venues: [{ count: 7 }], events: [{ count: 9 }] },
    ]);
    const rowQueries = fixtures.queries.filter((query) => !query.head);
    expect(rowQueries[0].select).toBe('*,countries(name)');
    expect(rowQueries.slice(1).map((q) => q.ids)).toEqual([
      ['c1', 'c2'],
      ['c1', 'c2'],
    ]);
    expect(rowQueries[1].scoped.slice().sort()).toEqual(['venues', 'venues.duplicate_of_id']);
    expect(rowQueries[2].scoped.slice().sort()).toEqual(['events', 'events.duplicate_of_id']);
  });
});
