/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const { state, useAuthMock } = vi.hoisted(() => ({
  state: { ids: [] as string[] },
  useAuthMock: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from() {
      const builder: unknown = new Proxy(
        {},
        {
          get(_t, prop: string) {
            if (prop === 'then') {
              return (onFulfilled: (v: unknown) => unknown) =>
                Promise.resolve({ data: state.ids.map((id) => ({ id })), error: null }).then(
                  onFulfilled,
                );
            }
            return () => builder;
          },
        },
      );
      return builder;
    },
  },
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: useAuthMock }));

import { usePlansBadge } from '../usePlansBadge';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  window.localStorage.clear();
  useAuthMock.mockReturnValue({ user: { id: 'u1' } });
});

describe('usePlansBadge', () => {
  it('counts reservations without a trip until the user has seen them', async () => {
    state.ids = ['r1'];
    const { result } = renderHook(() => usePlansBadge(), { wrapper });
    await waitFor(() => expect(result.current.count).toBe(1));
    act(() => result.current.acknowledge());
    expect(result.current.count).toBe(0);
  });

  it('stays cleared on the next visit and returns for a new reservation', async () => {
    state.ids = ['r1'];
    const first = renderHook(() => usePlansBadge(), { wrapper });
    await waitFor(() => expect(first.result.current.count).toBe(1));
    act(() => first.result.current.acknowledge());
    first.unmount();

    const again = renderHook(() => usePlansBadge(), { wrapper });
    await waitFor(() => expect(again.result.current.count).toBe(0));
    again.unmount();

    state.ids = ['r1', 'r2'];
    const later = renderHook(() => usePlansBadge(), { wrapper });
    await waitFor(() => expect(later.result.current.count).toBe(1));
  });
});
