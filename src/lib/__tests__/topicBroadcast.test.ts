import { describe, it, expect, vi } from 'vitest';

const { channels, removed } = vi.hoisted(() => ({
  channels: [] as Array<{ name: string; opts: unknown; cb?: (m: unknown) => void }>,
  removed: [] as string[],
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    channel(name: string, opts: unknown) {
      const rec: { name: string; opts: unknown; cb?: (m: unknown) => void } = { name, opts };
      channels.push(rec);
      const ch = {
        on(_t: string, _f: unknown, cb: (m: unknown) => void) {
          rec.cb = cb;
          return ch;
        },
        subscribe: () => ch,
        name,
      };
      return ch;
    },
    removeChannel: (ch: { name: string }) => removed.push(ch.name),
  },
}));

import { subscribeTopic } from '../topicBroadcast';

describe('subscribeTopic', () => {
  it('shares one private channel per topic and dispatches by event', () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = subscribeTopic('user:u1', 'user_achievements', a);
    const offB = subscribeTopic('user:u1', 'reservations', b);
    expect(channels).toHaveLength(1);
    expect(channels[0].opts).toEqual({ config: { private: true } });

    channels[0].cb!({ event: 'reservations', payload: { type: 'INSERT' } });
    expect(b).toHaveBeenCalledWith({ type: 'INSERT' });
    expect(a).not.toHaveBeenCalled();

    offA();
    expect(removed).toHaveLength(0);
    offB();
    expect(removed).toEqual(['user:u1']);

    subscribeTopic('user:u1', 'reservations', b)();
    expect(channels).toHaveLength(2);
  });
});
