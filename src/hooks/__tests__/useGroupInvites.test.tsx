import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGroupInvites, useResolveGroupInvite } from '../useGroupInvites';

const { rpc, auth } = vi.hoisted(() => ({
  rpc: vi.fn(),
  auth: { user: null as { id: string } | null },
}));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

beforeEach(() => {
  rpc.mockReset();
  auth.user = null;
});

describe('group invites', () => {
  it('deduplicates invite recipients and exposes failures to caller', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('Unavailable') });
    const { result } = renderHook(() => useGroupInvites(), setup());
    await act(async () => {
      await expect(
        result.current.inviteFriends({ groupId: 'g', userIds: ['a', 'a'] }),
      ).rejects.toThrow('Unavailable');
    });
    expect(rpc).toHaveBeenCalledWith('invite_friends_to_group', {
      p_group_id: 'g',
      p_friend_ids: ['a'],
    });
  });

  it('refreshes membership, invite state and inbox after acceptance', async () => {
    rpc.mockResolvedValue({ data: { group_id: 'g' }, error: null });
    const { client, wrapper } = setup();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useGroupInvites(), { wrapper });
    await act(() => result.current.acceptInvite('token'));
    for (const key of [
      'groups',
      'user-groups',
      'group-members',
      'group-invite',
      'group-invitation-review',
      'inbox-feed',
      'inbox-unread',
    ]) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] });
    }
  });

  it('resolves membership again when viewer signs in', async () => {
    rpc.mockResolvedValue({ data: { alreadyMember: false }, error: null });
    const { result, rerender } = renderHook(() => useResolveGroupInvite('token'), setup());
    await waitFor(() => expect(result.current.data?.alreadyMember).toBe(false));
    auth.user = { id: 'member' };
    rpc.mockResolvedValue({ data: { alreadyMember: true }, error: null });
    rerender();
    await waitFor(() => expect(result.current.data?.alreadyMember).toBe(true));
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});
