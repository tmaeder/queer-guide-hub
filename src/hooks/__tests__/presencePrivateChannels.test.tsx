import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const channels: { topic: string; opts: { config?: Record<string, unknown> } }[] = [];

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    channel: (topic: string, opts: { config?: Record<string, unknown> }) => {
      channels.push({ topic, opts });
      const ch = {
        on: () => ch,
        subscribe: () => ch,
        presenceState: () => ({}),
        track: async () => 'ok',
      };
      return ch;
    },
    removeChannel: vi.fn(),
  },
}));
const user = { id: 'u1' };
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user }) }));
vi.mock('@/hooks/useProfile', () => ({
  useProfile: () => ({ profile: { presence_visibility: { global_dot: true } } }),
}));

const { useConversationPresence, useGlobalPresence } = await import('../useConversationPresence');
const { useTripPresence } = await import('../useTripPresence');

beforeEach(() => {
  channels.length = 0;
});

describe('presence channels are private (99991796670457_private_presence_channels)', () => {
  it.each<[string, () => unknown, string]>([
    ['conversation', () => useConversationPresence('c1'), 'presence:conversation:c1'],
    ['global', () => useGlobalPresence(), 'presence:global'],
    ['trip', () => useTripPresence('t1'), 'trip-presence:t1'],
  ])('%s presence joins %s privately', (_name, hook, topic) => {
    const { unmount } = renderHook(hook);
    const joined = channels.find((c) => c.topic === topic);
    expect(joined, `no channel for ${topic}`).toBeTruthy();
    expect(joined!.opts.config).toMatchObject({ private: true, presence: { key: 'u1' } });
    unmount();
  });
});
