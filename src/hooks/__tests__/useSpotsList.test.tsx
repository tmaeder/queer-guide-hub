import { expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const state = vi.hoisted(() => ({
  user: { id: 'member' } as { id: string } | null,
  loading: false,
  rpc: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => state }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: state.rpc } }));

import { useSpotsList } from '../useSpotsList';

it('drops member-only results immediately on logout, including placeholder data', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  state.user = { id: 'member' };
  state.rpc.mockResolvedValueOnce({ data: [{ id: 'gated' }], error: null });
  const { result, rerender, unmount } = renderHook(
    ({ page }) => useSpotsList({ kind: null, q: '', page }),
    { wrapper, initialProps: { page: 0 } },
  );
  await waitFor(() => expect(result.current.data).toEqual([{ id: 'gated' }]));
  let finish: (value: unknown) => void = () => {};
  state.rpc.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  rerender({ page: 1 });
  expect(result.current.data).toEqual([{ id: 'gated' }]);
  expect(result.current.isPlaceholderData).toBe(true);
  state.user = null;
  rerender({ page: 1 });
  expect(result.current.data).toBeUndefined();
  expect(result.current.isPlaceholderData).toBe(false);
  await act(async () => finish({ data: [], error: null }));
  await waitFor(() => expect(result.current.data).toEqual([]));
  unmount();
  client.clear();
});
