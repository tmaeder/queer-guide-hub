/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const h = vi.hoisted(() => ({
  user: { id: 'me' } as { id: string } | null,
  profile: null as { presence_visibility: Record<string, boolean> } | null,
  rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
}));

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ profile: h.profile }) }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: h.rpc }));

import { HEARTBEAT_INTERVAL_MS, useOnlineHeartbeat } from '../useOnlineHeartbeat';

describe('useOnlineHeartbeat', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    h.user = { id: 'me' };
    h.profile = null;
    h.rpc.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('does nothing when signed out', () => {
    h.user = null;
    h.profile = { presence_visibility: { to_friends: true } };
    renderHook(() => useOnlineHeartbeat());
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 3);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('waits for the profile before calling', () => {
    renderHook(() => useOnlineHeartbeat());
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('beats now and then once a minute when opted in', () => {
    h.profile = { presence_visibility: { to_friends: true } };
    renderHook(() => useOnlineHeartbeat());
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith('touch_online_heartbeat');
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 2);
    expect(h.rpc).toHaveBeenCalledTimes(3);
  });

  it('calls once and stops when not opted in, so the server clears any old beat', () => {
    h.profile = { presence_visibility: { in_groups: true } };
    renderHook(() => useOnlineHeartbeat());
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 3);
    expect(h.rpc).toHaveBeenCalledTimes(1);
  });

  it('keeps beating for the global dot too (it is the heartbeat now, not a channel)', () => {
    h.profile = { presence_visibility: { global_dot: true } };
    renderHook(() => useOnlineHeartbeat());
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 2);
    expect(h.rpc).toHaveBeenCalledTimes(3);
  });

  it('stops beating after unmount', () => {
    h.profile = { presence_visibility: { to_friends: true } };
    const { unmount } = renderHook(() => useOnlineHeartbeat());
    unmount();
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 3);
    expect(h.rpc).toHaveBeenCalledTimes(1);
  });
});
