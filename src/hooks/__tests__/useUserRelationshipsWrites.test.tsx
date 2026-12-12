import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

const me = { id: 'me' };
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: me }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const calls: { op: string; arg?: unknown }[] = [];
let rows: unknown[] = [];
let writeError: unknown = null;
let writeGate: Promise<void> | null = null;

vi.mock('@/integrations/supabase/client', () => {
  const chain = () => {
    const c: Record<string, unknown> = {};
    const rec = (op: string) => (arg?: unknown) => {
      calls.push({ op, arg });
      return c;
    };
    for (const op of ['select', 'delete', 'update', 'insert', 'or', 'eq']) c[op] = rec(op);
    let isWrite = false;
    for (const op of ['delete', 'update', 'insert']) {
      c[op] = (arg?: unknown) => {
        isWrite = true;
        calls.push({ op, arg });
        return c;
      };
    }
    c.then = async (res: (v: unknown) => void) => {
      if (isWrite && writeGate) await writeGate;
      res({ data: rows, error: isWrite ? writeError : null });
    };
    return c;
  };
  return { supabase: { from: () => chain() } };
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

import { useUserRelationships } from '../useUserRelationships';

const ops = () => calls.map((c) => c.op);

describe('useUserRelationships writes', () => {
  beforeEach(() => {
    calls.length = 0;
    writeError = null;
    writeGate = null;
  });

  it('unfriend also removes a friendship the other person started', async () => {
    rows = [];
    const { result } = renderHook(() => useUserRelationships(), { wrapper: makeWrapper() });
    calls.length = 0;
    await act(() => result.current.removeRelationship('them'));
    const or = calls.find((c) => c.op === 'or')?.arg as string;
    expect(ops()[0]).toBe('delete');
    expect(or).toContain('and(user_id.eq.me,target_user_id.eq.them)');
    expect(or).toContain('and(user_id.eq.them,target_user_id.eq.me,relationship_type.eq.friend)');
  });

  it('block clears any friendship between the pair before inserting the block', async () => {
    rows = [];
    const { result } = renderHook(() => useUserRelationships(), { wrapper: makeWrapper() });
    calls.length = 0;
    await act(() => result.current.blockUser('them'));
    expect(ops().indexOf('delete')).toBeGreaterThanOrEqual(0);
    expect(ops().indexOf('delete')).toBeLessThan(ops().indexOf('insert'));
    expect(calls.find((c) => c.op === 'insert')?.arg).toMatchObject({ relationship_type: 'block' });
  });

  it('adding someone who already requested you accepts their request instead of a mirror row', async () => {
    rows = [
      {
        id: 'r1',
        user_id: 'them',
        target_user_id: 'me',
        relationship_type: 'friend',
        status: 'pending',
      },
    ];
    const { result } = renderHook(() => useUserRelationships(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.relationships).toHaveLength(1));
    calls.length = 0;
    await act(() => result.current.addFriend('them'));
    expect(ops()).not.toContain('insert');
    expect(calls.find((c) => c.op === 'update')?.arg).toEqual({ status: 'accepted' });
  });

  it('a rejected request still reads as pending to its sender', async () => {
    rows = [
      {
        id: 'r1',
        user_id: 'me',
        target_user_id: 'them',
        relationship_type: 'friend',
        status: 'rejected',
      },
    ];
    const { result } = renderHook(() => useUserRelationships(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.relationships).toHaveLength(1));
    expect(result.current.getRelationshipStatus('them')?.status).toBe('pending');
    expect(result.current.getSentRequests()).toHaveLength(1);
  });

  it('two components share one list, and a write refreshes both', async () => {
    rows = [];
    const wrapper = makeWrapper();
    const a = renderHook(() => useUserRelationships(), { wrapper });
    const b = renderHook(() => useUserRelationships(), { wrapper });
    await waitFor(() => expect(b.result.current.hasLoaded).toBe(true));
    rows = [
      {
        id: 'r1',
        user_id: 'me',
        target_user_id: 'them',
        relationship_type: 'friend',
        status: 'accepted',
      },
    ];
    await act(() => a.result.current.removeRelationship('x'));
    await waitFor(() => expect(b.result.current.getFriends()).toHaveLength(1));
  });
  it('lists each friend once when accepted rows exist in both directions', async () => {
    rows = [
      {
        id: 'outgoing',
        user_id: 'me',
        target_user_id: 'them',
        relationship_type: 'friend',
        status: 'accepted',
      },
      {
        id: 'incoming',
        user_id: 'them',
        target_user_id: 'me',
        relationship_type: 'friend',
        status: 'accepted',
      },
      {
        id: 'other',
        user_id: 'other',
        target_user_id: 'me',
        relationship_type: 'friend',
        status: 'accepted',
      },
    ];
    const { result } = renderHook(() => useUserRelationships(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.hasLoaded).toBe(true));
    const friends = result.current.getFriends();
    expect(friends).toHaveLength(2);
    expect(
      new Set(friends.map((row) => (row.user_id === 'me' ? row.target_user_id : row.user_id))),
    ).toEqual(new Set(['them', 'other']));
  });

  it('keeps actions busy in every consumer until a write finishes', async () => {
    rows = [];
    let release!: () => void;
    writeGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const wrapper = makeWrapper();
    const a = renderHook(() => useUserRelationships(), { wrapper });
    const b = renderHook(() => useUserRelationships(), { wrapper });
    await waitFor(() => expect(b.result.current.hasLoaded).toBe(true));
    let pending!: ReturnType<typeof a.result.current.addFriend>;
    act(() => {
      pending = a.result.current.addFriend('them');
    });
    await waitFor(() => expect(b.result.current.loading).toBe(true));
    await act(async () => {
      release();
      await pending;
    });
    await waitFor(() => expect(b.result.current.loading).toBe(false));
  });

  it('invalidates friend ids, profile visibility, counts and inbox after acceptance', async () => {
    rows = [];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useUserRelationships(), { wrapper });
    await act(() => result.current.acceptFriendRequest('r1'));
    for (const queryKey of [
      ['user-relationships', 'me'],
      ['friend-ids', 'me'],
      ['friend-profiles'],
      ['social-summary'],
      ['inbox-feed', 'me'],
      ['inbox-unread', 'me'],
    ])
      expect(invalidate).toHaveBeenCalledWith({ queryKey });
  });

  it('returns write failures and clears pending state', async () => {
    rows = [];
    writeError = { message: 'Denied' };
    const { result } = renderHook(() => useUserRelationships(), { wrapper: makeWrapper() });
    await act(async () => {
      expect(await result.current.addFriend('them')).toEqual({ error: 'Denied' });
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
  });
});
