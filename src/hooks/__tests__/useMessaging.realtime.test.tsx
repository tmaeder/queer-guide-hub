/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

type Handler = (payload: { new?: unknown; old?: unknown }) => unknown;
interface On {
  topic: string;
  table: string;
  event: string;
  filter?: string;
  handler: Handler;
}
const h = vi.hoisted(() => ({
  ons: [] as On[],
  fetches: 0,
  toast: { toast: () => {} },
  user: { id: 'u1' },
}));

const CONVS = [
  {
    id: 'c1',
    updated_at: '2026-12-07T10:00:00Z',
    participants: [
      { user_id: 'u1', receipt_read_at: null },
      { user_id: 'u2', receipt_read_at: null },
    ],
  },
  { id: 'c2', updated_at: '2026-12-07T09:00:00Z', participants: [] },
];

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => h.toast }));
vi.mock('@/lib/typingChannel', () => ({ sendTyping: vi.fn(), subscribeTyping: () => () => {} }));
vi.mock('@/lib/e2ee/session', () => ({
  decryptRow: async (_me: string, r: unknown) => r,
  encryptMessage: vi.fn(),
  heal: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        order: () => {
          h.fetches += 1;
          return Promise.resolve({ data: structuredClone(CONVS), error: null });
        },
      }),
    }),
    channel: (topic: string) => {
      const ch = {
        on(
          _kind: string,
          cfg: { table: string; event: string; filter?: string },
          handler: Handler,
        ) {
          h.ons.push({ topic, ...cfg, handler });
          return ch;
        },
        subscribe: () => ch,
      };
      return ch;
    },
    removeChannel: vi.fn(),
  },
}));

import { inFilters, useMessaging } from '../useMessaging';

beforeEach(() => {
  h.ons.length = 0;
  h.fetches = 0;
});

describe('inFilters', () => {
  it('chunks ids at 100 per filter and returns nothing for no ids', () => {
    const ids = Array.from({ length: 205 }, (_, i) => `id${i}`);
    const out = inFilters('conversation_id', ids);
    expect(out).toHaveLength(3);
    expect(out[0]).toBe(`conversation_id=in.(${ids.slice(0, 100).join(',')})`);
    expect(inFilters('id', [])).toEqual([]);
  });
});

describe('useMessaging realtime', () => {
  const latest = () => {
    const last = Math.max(...h.ons.map((o) => Number(o.topic.split(':').pop())));
    return h.ons.filter((o) => Number(o.topic.split(':').pop()) === last);
  };

  it('scopes message and conversation changes to this user’s conversations', async () => {
    renderHook(() => useMessaging());
    await waitFor(() =>
      expect(latest().some((o) => o.filter === 'conversation_id=in.(c1,c2)')).toBe(true),
    );
    const ons = latest();
    for (const t of ['messages', 'conversations'])
      expect(ons.filter((o) => o.table === t).every((o) => !!o.filter)).toBe(true);
    expect(ons.find((o) => o.table === 'conversations')?.filter).toBe('id=in.(c1,c2)');
    expect(ons.filter((o) => o.table === 'conversation_participants').map((o) => o.filter)).toEqual(
      expect.arrayContaining(['conversation_id=in.(c1,c2)', 'user_id=eq.u1']),
    );
  });

  it('patches a read receipt without refetching every conversation', async () => {
    const { result } = renderHook(() => useMessaging());
    await waitFor(() => expect(result.current.conversations).toHaveLength(2));
    const before = h.fetches;
    const receipt = latest().find(
      (o) => o.table === 'conversation_participants' && o.event === 'UPDATE',
    )!;
    act(() => {
      receipt.handler({
        new: { conversation_id: 'c1', user_id: 'u2', receipt_read_at: '2026-12-07T11:00:00Z' },
      });
    });
    expect(
      result.current.conversations[0].participants?.find((p) => p.user_id === 'u2')
        ?.receipt_read_at,
    ).toBe('2026-12-07T11:00:00Z');
    expect(h.fetches).toBe(before);
  });

  it('refetches when this user joins a new conversation', async () => {
    const { result } = renderHook(() => useMessaging());
    await waitFor(() => expect(result.current.conversations).toHaveLength(2));
    const before = h.fetches;
    const joined = latest().find((o) => o.filter === 'user_id=eq.u1')!;
    await act(async () => {
      joined.handler({ new: { conversation_id: 'c3', user_id: 'u1' } });
    });
    await waitFor(() => expect(h.fetches).toBe(before + 1));
  });
});
