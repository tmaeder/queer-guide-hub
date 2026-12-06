import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const rpc = vi.fn();
const from = vi.fn();

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    from: (...args: unknown[]) => from(...args),
  },
}));

import { useSocialSummary } from '../useSocialSummary';

function headCount(count: number) {
  const chain = {
    select: () => chain,
    eq: () => Promise.resolve({ count, error: null }),
  };
  return chain;
}

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('useSocialSummary', () => {
  beforeEach(() => {
    rpc.mockReset();
    from.mockReset();
    from.mockImplementation((table: string) => headCount(table === 'group_memberships' ? 2 : 7));
  });

  it('reads friends and mutual from the RPC, not from user_relationships', async () => {
    rpc.mockResolvedValue({ data: { friends: 42, mutual: 4 }, error: null });
    const { result } = renderHook(() => useSocialSummary('u1'), { wrapper });
    await waitFor(() => expect(result.current.data).toBeDefined());

    expect(rpc).toHaveBeenCalledWith('get_user_social_counts', { p_user_id: 'u1' });
    expect(from).not.toHaveBeenCalledWith('user_relationships');
    expect(result.current.data).toEqual({ friends: 42, mutual: 4, groups: 2, posts: 7 });
  });

  it('treats a NULL RPC answer (not allowed to see) as zero friends', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const { result } = renderHook(() => useSocialSummary('u1'), { wrapper });
    await waitFor(() => expect(result.current.data).toBeDefined());

    expect(result.current.data?.friends).toBe(0);
    expect(result.current.data?.mutual).toBeNull();
  });
});
