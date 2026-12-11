import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';

const deleteResult = vi.hoisted(() => ({
  current: { data: [{ id: 'trip-1' }], error: null } as {
    data: { id: string }[] | null;
    error: { message: string } | null;
  },
}));
const eqSpy = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u-1' } }) }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      delete: () => ({
        eq: (col: string, val: string) => {
          eqSpy(col, val);
          return { select: async () => deleteResult.current };
        },
      }),
    }),
  },
}));

import { TripNotDeletedError, canDeleteTrip, useTripMutations } from '../useTrips';

const wrapper = () => {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
};

describe('deleteTrip', () => {
  beforeEach(() => {
    eqSpy.mockClear();
    deleteResult.current = { data: [{ id: 'trip-1' }], error: null };
  });

  it('resolves when the row was deleted', async () => {
    const { result } = renderHook(() => useTripMutations(), { wrapper: wrapper() });
    await expect(result.current.deleteTrip.mutateAsync('trip-1')).resolves.toBeUndefined();
    expect(eqSpy).toHaveBeenCalledWith('id', 'trip-1');
  });

  it('fails when RLS let no row be deleted, instead of reporting success', async () => {
    deleteResult.current = { data: [], error: null };
    const { result } = renderHook(() => useTripMutations(), { wrapper: wrapper() });
    await expect(result.current.deleteTrip.mutateAsync('trip-1')).rejects.toBeInstanceOf(
      TripNotDeletedError,
    );
  });

  it('passes a database error through', async () => {
    deleteResult.current = { data: null, error: { message: 'boom' } };
    const { result } = renderHook(() => useTripMutations(), { wrapper: wrapper() });
    await expect(result.current.deleteTrip.mutateAsync('trip-1')).rejects.toMatchObject({
      message: 'boom',
    });
  });
});

describe('canDeleteTrip', () => {
  it('allows only the owner', () => {
    expect(canDeleteTrip({ owner_id: 'u-1' }, 'u-1')).toBe(true);
    expect(canDeleteTrip({ owner_id: 'u-1' }, 'u-2')).toBe(false);
    expect(canDeleteTrip({ owner_id: 'u-1' }, null)).toBe(false);
  });
});
