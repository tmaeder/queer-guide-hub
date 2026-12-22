/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

type Handler = (payload: Record<string, unknown>) => unknown;
interface On {
  topic: string;
  event: string;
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
vi.mock('@/lib/topicBroadcast', () => ({
  subscribeTopic: (topic: string, event: string, handler: Handler) => {
    const on = { topic, event, handler };
    h.ons.push(on);
    return () => {
      h.ons.splice(h.ons.indexOf(on), 1);
    };
  },
}));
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
    removeChannel: vi.fn(),
  },
}));

import { useMessaging } from '../useMessaging';

beforeEach(() => {
  h.ons.length = 0;
  h.fetches = 0;
});

describe('useMessaging realtime', () => {
  const on = (event: string) => h.ons.find((o) => o.event === event)!;

  it('listens on the private secure:<uid> topic only', async () => {
    const { result } = renderHook(() => useMessaging());
    await waitFor(() => expect(result.current.conversations).toHaveLength(2));
    expect(new Set(h.ons.map((o) => o.topic))).toEqual(new Set(['secure:u1']));
    expect(h.ons.map((o) => o.event).sort()).toEqual([
      'conversation_participants',
      'conversations',
      'message_reactions',
      'messages',
    ]);
  });

  it('patches a read receipt without refetching every conversation', async () => {
    const { result } = renderHook(() => useMessaging());
    await waitFor(() => expect(result.current.conversations).toHaveLength(2));
    const before = h.fetches;
    act(() => {
      on('conversation_participants').handler({
        type: 'UPDATE',
        new: { conversation_id: 'c1', user_id: 'u2', receipt_read_at: '2026-12-07T11:00:00Z' },
      });
    });
    expect(
      result.current.conversations[0].participants?.find((p) => p.user_id === 'u2')
        ?.receipt_read_at,
    ).toBe('2026-12-07T11:00:00Z');
    expect(h.fetches).toBe(before);
  });

  it('ignores conversation updates outside this view', async () => {
    const { result } = renderHook(() => useMessaging());
    await waitFor(() => expect(result.current.conversations).toHaveLength(2));
    act(() => {
      on('conversations').handler({ type: 'UPDATE', new: { id: 'c9', title: 'x' } });
    });
    expect(result.current.conversations.map((c) => c.id)).toEqual(['c1', 'c2']);
  });

  it('refetches when this user joins a new conversation', async () => {
    const { result } = renderHook(() => useMessaging());
    await waitFor(() => expect(result.current.conversations).toHaveLength(2));
    const before = h.fetches;
    await act(async () => {
      on('conversation_participants').handler({
        type: 'INSERT',
        new: { conversation_id: 'c3', user_id: 'u1' },
      });
    });
    await waitFor(() => expect(h.fetches).toBe(before + 1));
  });
});
