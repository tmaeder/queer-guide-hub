import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const rpc = vi.fn(async (_name: string, _args: Record<string, unknown>) => ({
  data: [{ user_id: 'b' }],
  error: null,
}));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedRpc: (name: string, args: Record<string, unknown>) => rpc(name, args),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ profile: null }) }));

const { useOnlineMembers } = await import('../useOnlineHeartbeat');

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

describe('useOnlineMembers', () => {
  it('asks the server about the de-duplicated ids and returns who is online', async () => {
    const { result } = renderHook(() => useOnlineMembers(['b', null, 'a', 'b', undefined]), {
      wrapper,
    });
    await waitFor(() => expect(result.current.has('b')).toBe(true));
    expect(rpc).toHaveBeenCalledWith('get_online_members', { p_user_ids: ['a', 'b'] });
    expect(result.current.has('a')).toBe(false);
  });

  it('does not call the server with no ids', () => {
    rpc.mockClear();
    renderHook(() => useOnlineMembers([null]), { wrapper });
    expect(rpc).not.toHaveBeenCalled();
  });
});
