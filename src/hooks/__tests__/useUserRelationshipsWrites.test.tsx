import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

const me = { id: 'me' };
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: me }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const calls: { op: string; arg?: unknown }[] = [];
let rows: unknown[] = [];

vi.mock('@/integrations/supabase/client', () => {
  const chain = () => {
    const c: Record<string, unknown> = {};
    const rec = (op: string) => (arg?: unknown) => {
      calls.push({ op, arg });
      return c;
    };
    for (const op of ['select', 'delete', 'update', 'insert', 'or', 'eq']) c[op] = rec(op);
    c.then = (res: (v: unknown) => void) => res({ data: rows, error: null });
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
      { id: 'r1', user_id: 'them', target_user_id: 'me', relationship_type: 'friend', status: 'pending' },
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
      { id: 'r1', user_id: 'me', target_user_id: 'them', relationship_type: 'friend', status: 'rejected' },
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
      { id: 'r1', user_id: 'me', target_user_id: 'them', relationship_type: 'friend', status: 'accepted' },
    ];
    await act(() => a.result.current.removeRelationship('x'));
    await waitFor(() => expect(b.result.current.getFriends()).toHaveLength(1));
  });
});
