/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';

type Handler = (payload: Record<string, unknown>) => void;

const h = vi.hoisted(() => ({
  user: { id: 'me' } as { id: string } | null,
  handlers: {} as Record<string, Handler>,
  share: vi.fn(() => Promise.resolve(0)),
  firstDevice: vi.fn(() => Promise.resolve(false)),
  keysChanged: vi.fn(),
  removeChannel: vi.fn(),
}));

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock('@/lib/e2ee/session', () => ({
  shareMissingKeys: h.share,
  keysChanged: h.keysChanged,
  ensureFirstDevice: h.firstDevice,
}));
vi.mock('@/lib/topicBroadcast', () => ({
  subscribeTopic: (topic: string, event: string, fn: Handler) => {
    if (topic !== `secure:${h.user?.id}`) throw new Error(`unexpected topic ${topic}`);
    h.handlers[event] = fn;
    return h.removeChannel;
  },
}));

import { SHARE_KEYS_INTERVAL_MS, useShareMessageKeys } from '../useShareMessageKeys';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('useShareMessageKeys', () => {
  beforeEach(() => {
    h.user = { id: 'me' };
    h.handlers = {};
    h.share.mockClear();
    h.keysChanged.mockClear();
    h.removeChannel.mockClear();
    h.firstDevice.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('gives a member with no device one on sign-in', async () => {
    renderHook(() => useShareMessageKeys());
    // The key code loads on demand, so the call lands a tick later.
    await flush();
    expect(h.firstDevice).toHaveBeenCalledWith('me');
  });

  it('does nothing when signed out', () => {
    h.user = null;
    renderHook(() => useShareMessageKeys());
    expect(h.share).not.toHaveBeenCalled();
    expect(h.firstDevice).not.toHaveBeenCalled();
    expect(h.handlers).toEqual({});
  });

  it('shares at once when another participant publishes an epoch (their new device)', async () => {
    renderHook(() => useShareMessageKeys());
    await flush();
    h.share.mockClear();
    h.handlers.e2ee_conversation_epochs({
      type: 'INSERT',
      new: { conversation_id: 'c1', created_by: 'them' },
    });
    await flush();
    expect(h.keysChanged).toHaveBeenCalledWith('c1');
    expect(h.share).toHaveBeenCalledWith('me');
  });

  it('does not re-share for an epoch this user published', async () => {
    renderHook(() => useShareMessageKeys());
    await flush();
    h.share.mockClear();
    h.handlers.e2ee_conversation_epochs({
      type: 'INSERT',
      new: { conversation_id: 'c1', created_by: 'me' },
    });
    expect(h.share).not.toHaveBeenCalled();
  });

  it('a new wrap marks the conversation changed, so locked messages retry', async () => {
    renderHook(() => useShareMessageKeys());
    h.handlers.e2ee_key_wraps({ type: 'INSERT', new: { conversation_id: 'c2' } });
    await flush();
    expect(h.keysChanged).toHaveBeenCalledWith('c2');
  });

  it('keeps the once-a-minute backstop and cleans up', async () => {
    vi.useFakeTimers();
    const { unmount } = renderHook(() => useShareMessageKeys());
    await vi.advanceTimersByTimeAsync(SHARE_KEYS_INTERVAL_MS * 2);
    expect(h.share).toHaveBeenCalledTimes(3);
    unmount();
    expect(h.removeChannel).toHaveBeenCalled();
  });
});
