/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';

const fixtures = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  scope: undefined as string | undefined,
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
  },
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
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
vi.mock('@/config/contentTypeRegistry', () => ({
  getContentType: (id: string) =>
    id === 'venues' ? { ...fixtures.venueConfig, listScope: fixtures.scope } : null,
  getContentTypeIds: () => ['venues'],
}));

import { useContentListController } from '../useContentListController';

function wrapper({ children }: { children: ReactNode }) {
  return <MemoryRouter>{children}</MemoryRouter>;
}

describe('useContentListController', () => {
  beforeEach(() => {
    fixtures.rows = [];
    fixtures.scope = undefined;
    fixtures.scopedQueries = [];
  });

  it('restricts both displayed records and total count to the collection', async () => {
    fixtures.scope = 'event_type.eq.tour';
    const { result } = renderHook(() => useContentListController({ contentTypeId: 'venues' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fixtures.scopedQueries).toEqual(
      expect.arrayContaining([
        { head: false, scope: 'event_type.eq.tour' },
        { head: true, scope: 'event_type.eq.tour' },
      ]),
    );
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
