import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

interface Binding {
  event: string;
  filter?: string;
  callback: () => void;
}
class MockChannel {
  bindings: Binding[] = [];
  subscribed = false;
  closed = false;
  constructor(public name: string) {}
  on = vi.fn((_kind: string, options: Omit<Binding, 'callback'>, callback: () => void) => {
    if (this.subscribed) throw new Error('cannot add callbacks after subscribe()');
    this.bindings.push({ ...options, callback });
    return this;
  });
  subscribe = vi.fn(() => {
    this.subscribed = true;
    return this;
  });
  emit(table: string) {
    this.bindings.filter((b) => b.event === table).forEach((b) => b.callback());
  }
}
const mocks = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string; version?: number } | null,
  channels: [] as MockChannel[],
  unread: 2,
  rpc: vi.fn(),
  channel: vi.fn(),
  remove: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: mocks.rpc }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { channel: mocks.channel, removeChannel: mocks.remove },
}));
import { useInboxFeed, useInboxRealtime, useInboxUnreadCount } from '../useInboxFeed';

function Realtime({ children }: { children: React.ReactNode }) {
  useInboxRealtime();
  return children;
}

const clients: QueryClient[] = [];
function makeClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  clients.push(client);
  return client;
}
function wrapperFor(client: QueryClient) {
  return ({ children }: { children: React.ReactNode }) => {
    const provider = React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(Realtime, { children }),
    );
    return provider;
  };
}
function feedCalls() {
  return mocks.rpc.mock.calls.filter(([name]) => name === 'get_inbox_feed');
}

beforeEach(() => {
  mocks.user = { id: 'user-1' };
  mocks.unread = 2;
  mocks.channels = [];
  mocks.rpc.mockReset().mockImplementation((name: string) =>
    Promise.resolve({
      data: name === 'get_inbox_unread_counts' ? { all: mocks.unread } : [],
      error: null,
    }),
  );
  mocks.channel.mockReset().mockImplementation((name: string) => {
    const existing = mocks.channels.find((c) => c.name === name && !c.closed);
    if (existing) return existing;
    const channel = new MockChannel(name);
    mocks.channels.push(channel);
    return channel;
  });
  mocks.remove.mockReset().mockImplementation(async (channel: MockChannel) => {
    // The SDK tears down only after asynchronous unsubscribe completes.
    await Promise.resolve();
    channel.closed = true;
    return 'ok';
  });
});
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

describe('useInboxFeed', () => {
  it('returns the expected shape and queries the current user', async () => {
    const { result } = renderHook(() => useInboxFeed('all'), { wrapper: wrapperFor(makeClient()) });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items).toEqual([]);
    expect(result.current.unreadCount).toBe(2);
    expect(typeof result.current.fetchNextPage).toBe('function');
    expect(mocks.rpc).toHaveBeenCalledWith(
      'get_inbox_feed',
      expect.objectContaining({ p_user: 'user-1', p_filter: 'all' }),
    );
  });

  it("accepts the 'groups' filter", async () => {
    const { result } = renderHook(() => useInboxFeed('groups'), {
      wrapper: wrapperFor(makeClient()),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(mocks.rpc).toHaveBeenCalledWith(
      'get_inbox_feed',
      expect.objectContaining({ p_filter: 'groups' }),
    );
  });

  it('shares one channel across three feed consumers and retains it until the last unmount', async () => {
    const client = makeClient();
    const wrapper = wrapperFor(client);
    const first = renderHook(() => useInboxFeed('all'), { wrapper });
    const second = renderHook(() => useInboxFeed('alerts'), { wrapper });
    const third = renderHook(() => useInboxFeed('groups'), { wrapper });
    await waitFor(() =>
      expect([first, second, third].every((view) => !view.result.current.loading)).toBe(true),
    );
    expect(mocks.channel).toHaveBeenCalledOnce();
    expect(feedCalls()).toHaveLength(3);
    const channel = mocks.channels[0];
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    first.unmount();
    expect(mocks.remove).not.toHaveBeenCalled();
    act(() => channel.emit('inbox_changed'));
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(2));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['inbox-feed', 'user-1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['inbox-unread', 'user-1'] });
    second.unmount();
    expect(mocks.remove).not.toHaveBeenCalled();
    third.unmount();
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(channel));
    invalidate.mockClear();
    act(() => channel.emit('inbox_changed'));
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('invalidates once per event while refreshing all active feed filters', async () => {
    const client = makeClient();
    const { result } = renderHook(
      () => [useInboxFeed('all'), useInboxFeed('alerts'), useInboxFeed('groups')],
      { wrapper: wrapperFor(client) },
    );
    await waitFor(() => expect(result.current.every((feed) => !feed.loading)).toBe(true));
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    mocks.rpc.mockClear();
    act(() => mocks.channels.forEach((channel) => channel.emit('inbox_changed')));
    await waitFor(() => expect(feedCalls()).toHaveLength(3));
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(2));
    expect(new Set(feedCalls().map(([, args]) => args.p_filter))).toEqual(
      new Set(['all', 'alerts', 'groups']),
    );
  });

  it('does not reconnect for a refreshed user object with the same ID', async () => {
    const view = renderHook(() => useInboxFeed(), { wrapper: wrapperFor(makeClient()) });
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    mocks.user = { id: 'user-1', version: 2 };
    view.rerender();
    expect(mocks.channel).toHaveBeenCalledOnce();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('refreshes both active query clients on one private topic', async () => {
    const firstClient = makeClient();
    const secondClient = makeClient();
    const first = renderHook(() => useInboxFeed(), { wrapper: wrapperFor(firstClient) });
    const second = renderHook(() => useInboxFeed(), { wrapper: wrapperFor(secondClient) });
    await waitFor(() =>
      expect(!first.result.current.loading && !second.result.current.loading).toBe(true),
    );
    expect(mocks.channel).toHaveBeenCalledOnce();
    const invalidateFirst = vi.spyOn(firstClient, 'invalidateQueries');
    const invalidateSecond = vi.spyOn(secondClient, 'invalidateQueries');
    act(() => mocks.channels[0].emit('inbox_changed'));
    await waitFor(() => expect(invalidateFirst).toHaveBeenCalledTimes(2));
    expect(invalidateSecond).toHaveBeenCalledTimes(2);
  });

  it('changes ownership on account switch and releases the subscription on sign-out', async () => {
    const client = makeClient();
    const view = renderHook(() => useInboxFeed(), { wrapper: wrapperFor(client) });
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    const old = mocks.channels[0];
    mocks.user = { id: 'user-2' };
    view.rerender();
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(old);
    expect(mocks.channel).toHaveBeenCalledWith('inbox:user-2', { config: { private: true } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    act(() => old.emit('inbox_changed'));
    expect(invalidate).not.toHaveBeenCalled();
    act(() => mocks.channels[1].emit('inbox_changed'));
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['inbox-feed', 'user-2'] }),
    );
    mocks.user = null;
    view.rerender();
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledTimes(2));
    expect(mocks.channel).toHaveBeenCalledTimes(2);
  });

  it('reuses the private topic during effect replay', async () => {
    mocks.remove.mockImplementation(() => new Promise(() => {}));
    const view = renderHook(() => useInboxFeed(), {
      wrapper: wrapperFor(makeClient()),
      reactStrictMode: true,
    });
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    expect(mocks.channel).toHaveBeenCalledOnce();
    expect(mocks.remove).not.toHaveBeenCalled();
    view.unmount();
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledOnce());
  });
});

describe('useInboxUnreadCount', () => {
  it('serves three badge consumers with one count query and no feed query', async () => {
    const client = makeClient();
    const { result } = renderHook(
      () => [useInboxUnreadCount(), useInboxUnreadCount(), useInboxUnreadCount()],
      {
        wrapper: wrapperFor(client),
      },
    );
    await waitFor(() => expect(result.current.every((count) => count === 2)).toBe(true));
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('get_inbox_unread_counts', {
      p_user: 'user-1',
    });
    expect(feedCalls()).toHaveLength(0);
    expect(client.getQueryCache().findAll({ queryKey: ['inbox-feed'] })).toHaveLength(0);
    expect(mocks.channel).toHaveBeenCalledOnce();
  });

  it('shares live updates and count cache with a feed, then stops refetching inactive rows', async () => {
    const client = makeClient();
    const wrapper = wrapperFor(client);
    const count = renderHook(() => useInboxUnreadCount(), { wrapper });
    await waitFor(() => expect(count.result.current).toBe(2));
    const feed = renderHook(() => useInboxFeed('all'), { wrapper });
    await waitFor(() => expect(feed.result.current.loading).toBe(false));
    expect(feedCalls()).toHaveLength(1);
    expect(
      mocks.rpc.mock.calls.filter(([name]) => name === 'get_inbox_unread_counts'),
    ).toHaveLength(1);
    expect(mocks.channel).toHaveBeenCalledOnce();
    feed.unmount();
    expect(mocks.remove).not.toHaveBeenCalled();
    mocks.rpc.mockClear();
    mocks.unread = 5;
    act(() => mocks.channels[0].emit('inbox_changed'));
    await waitFor(() => expect(count.result.current).toBe(5));
    expect(feedCalls()).toHaveLength(0);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('get_inbox_unread_counts', {
      p_user: 'user-1',
    });
    count.unmount();
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledOnce());
  });

  it('reports the count request loading state', async () => {
    let resolve!: (value: { data: { all: number }; error: null }) => void;
    mocks.rpc.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const { result } = renderHook(() => useInboxUnreadCount(), {
      wrapper: wrapperFor(makeClient()),
    });
    expect(result.current).toBe(0);
    await act(async () => {
      resolve({ data: { all: 7 }, error: null });
    });
    await waitFor(() => expect(result.current).toBe(7));
    expect(feedCalls()).toHaveLength(0);
  });

  it('does no work while signed out and releases its observer on sign-out', async () => {
    mocks.user = null;
    const view = renderHook(() => useInboxUnreadCount(), { wrapper: wrapperFor(makeClient()) });
    expect(view.result.current).toBe(0);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.channel).not.toHaveBeenCalled();
    mocks.user = { id: 'user-1' };
    view.rerender();
    await waitFor(() => expect(view.result.current).toBe(2));
    expect(feedCalls()).toHaveLength(0);
    mocks.user = null;
    view.rerender();
    expect(view.result.current).toBe(0);
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledOnce());
  });

  it('preserves the zero-count fallback when the count RPC fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    const { result } = renderHook(() => useInboxUnreadCount(), {
      wrapper: wrapperFor(makeClient()),
    });
    expect(result.current).toBe(0);
    expect(feedCalls()).toHaveLength(0);
    await waitFor(() => expect(console.error).toHaveBeenCalledOnce());
  });
});
