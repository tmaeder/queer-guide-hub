import { describe, it, expect, vi, beforeEach } from 'vitest';

type Handler = (msg: { payload?: unknown }) => void;
const created: {
  topic: string;
  opts: unknown;
  handlers: Record<string, Handler>;
  subscribe: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
}[] = [];
const removeChannel = vi.fn();

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    channel: (topic: string, opts: unknown) => {
      const ch = {
        topic,
        opts,
        handlers: {} as Record<string, Handler>,
        subscribe: vi.fn(),
        send: vi.fn(async () => 'ok'),
        on(_type: string, filter: { event: string }, cb: Handler) {
          ch.handlers[filter.event] = cb;
          return ch;
        },
      };
      created.push(ch);
      return ch;
    },
    removeChannel: (c: unknown) => removeChannel(c),
  },
}));

const { subscribeTyping, sendTyping } = await import('../typingChannel');

beforeEach(() => {
  created.length = 0;
  removeChannel.mockClear();
});

describe('typingChannel', () => {
  it('shares one PRIVATE channel per conversation and removes it after the last listener', () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = subscribeTyping('c1', a);
    const offB = subscribeTyping('c1', b);
    expect(created).toHaveLength(1);
    expect(created[0].topic).toBe('typing:c1');
    expect(created[0].opts).toEqual({ config: { private: true } });
    expect(created[0].subscribe).toHaveBeenCalledTimes(1);

    created[0].handlers.typing({ payload: { user_id: 'u2', display_name: 'ignored' } });
    expect(a).toHaveBeenCalledWith({ userId: 'u2', typing: true });
    expect(b).toHaveBeenCalledWith({ userId: 'u2', typing: true });

    offA();
    expect(removeChannel).not.toHaveBeenCalled();
    offB();
    expect(removeChannel).toHaveBeenCalledWith(created[0]);
  });

  it('ignores payloads without a user id', () => {
    const l = vi.fn();
    const off = subscribeTyping('c2', l);
    created[0].handlers.typing({ payload: { display_name: 'x' } });
    created[0].handlers.stop_typing({});
    expect(l).not.toHaveBeenCalled();
    off();
  });

  it('sends only the user id, on the joined channel', async () => {
    const off = subscribeTyping('c3', vi.fn());
    await sendTyping('c3', 'me', true);
    await sendTyping('c3', 'me', false);
    expect(created).toHaveLength(1);
    expect(created[0].send).toHaveBeenNthCalledWith(1, {
      type: 'broadcast',
      event: 'typing',
      payload: { user_id: 'me' },
    });
    expect(created[0].send).toHaveBeenNthCalledWith(2, {
      type: 'broadcast',
      event: 'stop_typing',
      payload: { user_id: 'me' },
    });
    off();
  });
});
