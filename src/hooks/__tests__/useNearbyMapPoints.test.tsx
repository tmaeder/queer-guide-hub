import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const rpcMock = vi.fn();
const fromMock = vi.fn();

vi.mock('@/integrations/supabase/untyped', () => ({
  untypedRpc: (...args: unknown[]) => rpcMock(...args),
}));

/** A chainable PostgREST stub that resolves to the rows registered per table. */
const tableRows: Record<string, unknown[]> = {};
function chain(table: string) {
  const result = Promise.resolve({ data: tableRows[table] ?? [], error: null });
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'gte', 'lte', 'not', 'limit', 'eq', 'neq', 'or', 'is']) q[m] = () => q;
  q.then = result.then.bind(result);
  q.catch = result.catch.bind(result);
  return q;
}
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      fromMock(table);
      return chain(table);
    },
  },
}));

import { useNearbyMapPoints } from '@/hooks/useNearbyMapPoints';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const near = (d: number) => 52.52 + d;

beforeEach(() => {
  rpcMock.mockReset();
  fromMock.mockReset();
  for (const k of Object.keys(tableRows)) delete tableRows[k];
});

describe('useNearbyMapPoints', () => {
  it('reads venues and events from the nearby_map_points RPC, hotels directly', async () => {
    rpcMock.mockResolvedValue({
      data: [
        {
          kind: 'venue',
          id: 'v1',
          slug: 'bar',
          name: 'Bar',
          latitude: near(0.001),
          longitude: 13.405,
        },
        {
          kind: 'event',
          id: 'e1',
          slug: 'party',
          name: 'Party',
          latitude: near(0.002),
          longitude: 13.405,
        },
      ],
      error: null,
    });
    tableRows.hotels = [
      { id: 'h1', slug: 'inn', name: 'Inn', latitude: near(0.003), longitude: 13.405 },
    ];

    const { result } = renderHook(() => useNearbyMapPoints({ lat: 52.52, lng: 13.405 }), {
      wrapper,
    });
    await waitFor(() => expect(result.current).toHaveLength(3));

    expect(rpcMock).toHaveBeenCalledWith('nearby_map_points', {
      p_lat: 52.52,
      p_lng: 13.405,
      p_radius_km: 3,
      p_per_type: 40,
    });
    expect(fromMock.mock.calls.map((c) => c[0])).toEqual(['hotels']);
    expect(result.current.map((m) => m.id)).toEqual(['venue:v1', 'event:e1', 'hotel:h1']);
    expect(result.current[1].linkTo).toBe('/events/party');
  });

  it('falls back to the direct reads when the RPC is unavailable', async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: 'function not found' } });
    tableRows.venues = [
      { id: 'v1', slug: 'bar', name: 'Bar', latitude: near(0.001), longitude: 13.405 },
    ];
    tableRows.events = [
      { id: 'e1', slug: 'party', title: 'Party', latitude: near(0.002), longitude: 13.405 },
    ];

    const { result } = renderHook(() => useNearbyMapPoints({ lat: 52.52, lng: 13.405 }), {
      wrapper,
    });
    await waitFor(() => expect(result.current).toHaveLength(2));

    expect(fromMock.mock.calls.map((c) => c[0]).sort()).toEqual(['events', 'hotels', 'venues']);
  });

  it('excludes the focus entity', async () => {
    rpcMock.mockResolvedValue({
      data: [
        { kind: 'venue', id: 'self', slug: 'me', name: 'Me', latitude: 52.52, longitude: 13.405 },
        {
          kind: 'venue',
          id: 'v2',
          slug: 'other',
          name: 'Other',
          latitude: near(0.001),
          longitude: 13.405,
        },
      ],
      error: null,
    });
    const { result } = renderHook(
      () =>
        useNearbyMapPoints({ lat: 52.52, lng: 13.405, excludeType: 'venue', excludeId: 'self' }),
      { wrapper },
    );
    await waitFor(() => expect(result.current).toHaveLength(1));
    expect(result.current[0].id).toBe('venue:v2');
  });
});
