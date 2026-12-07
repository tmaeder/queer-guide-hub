/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

// One friendship in each direction plus one where "me" is the target.
const rows = [
  { user_id: 'me', target_user_id: 'f-1' },
  { user_id: 'f-2', target_user_id: 'me' },
  { user_id: 'me', target_user_id: 'f-3' },
];

const profiles = [
  { user_id: 'f-2', display_name: 'Zoe', avatar_url: null },
  { user_id: 'f-3', display_name: 'Ana', avatar_url: null },
];

vi.mock('@/integrations/supabase/client', () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    or: () => Promise.resolve({ data: rows, error: null }),
    in: () => Promise.resolve({ data: profiles, error: null }),
  };
  return { supabase: { from: () => chain } };
});
// The friends-only heartbeat: f-1 shares only with friends (not on the global
// channel). 'stranger-2' can never come back from the server, which checks the
// friendship; it is here to prove the client would drop it anyway.
const heartbeatRpc = vi.fn(() =>
  Promise.resolve({ data: [{ user_id: 'f-1' }, { user_id: 'stranger-2' }], error: null }),
);
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedRpc: (fn: string) => {
    if (fn !== 'get_online_friends') throw new Error(`unexpected rpc ${fn}`);
    return heartbeatRpc();
  },
}));
vi.mock('@/hooks/useConversationPresence', () => ({
  useGlobalPresence: () => new Set(['f-2', 'f-3', 'stranger']),
}));

import { useFriendIds, useOnlineFriendIds, useOnlineFriends } from '../useFriendIds';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('useFriendIds', () => {
  it('returns the other side of each friendship row', async () => {
    const { result } = renderHook(() => useFriendIds('me'), { wrapper });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect([...result.current.data!].sort()).toEqual(['f-1', 'f-2', 'f-3']);
  });
});

describe('useOnlineFriendIds', () => {
  it('merges the global dot and the friends-only heartbeat, ignoring non-friends', async () => {
    const { result } = renderHook(() => useOnlineFriendIds('me'), { wrapper });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toEqual(['f-1', 'f-2', 'f-3']));
    expect(heartbeatRpc).toHaveBeenCalled();
  });

  it('still counts global-dot friends when the heartbeat query fails', async () => {
    heartbeatRpc.mockImplementationOnce(() =>
      Promise.resolve({ data: null, error: { message: 'boom' } } as never),
    );
    const { result } = renderHook(() => useOnlineFriendIds('me'), { wrapper });
    await waitFor(() => expect(result.current).toEqual(['f-2', 'f-3']));
  });
});

describe('useOnlineFriends', () => {
  it('lists only online friends, alphabetically, with their profiles', async () => {
    const { result } = renderHook(() => useOnlineFriends('me'), { wrapper });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current?.length).toBe(3));
    // f-1 has no loaded profile yet, so it sorts first with an empty name.
    expect(result.current!.map((f) => f.user_id)).toEqual(['f-1', 'f-3', 'f-2']);
    // Online non-friends never appear, from either source.
    expect(
      result.current!.some((f) => f.user_id === 'stranger' || f.user_id === 'stranger-2'),
    ).toBe(false);
  });
});
