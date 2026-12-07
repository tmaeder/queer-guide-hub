import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));

import { useSetMessageTtl, useUnexpired } from '../useDisappearingMessages';

describe('useUnexpired', () => {
  beforeEach(() => vi.useFakeTimers({ now: 10_000 }));
  afterEach(() => vi.useRealTimers());

  it('drops a message when its timer runs out, without a new list', () => {
    const list = [
      { id: 'a', expires_at: new Date(12_000).toISOString() },
      { id: 'b', expires_at: null },
    ];
    const { result } = renderHook(() => useUnexpired(list));
    expect(result.current.map((m) => m.id)).toEqual(['a', 'b']);
    act(() => vi.advanceTimersByTime(2_100));
    expect(result.current.map((m) => m.id)).toEqual(['b']);
  });

  it('hides a message already expired when it arrives', () => {
    const { result } = renderHook(() =>
      useUnexpired([{ id: 'old', expires_at: new Date(9_000).toISOString() }]),
    );
    expect(result.current).toEqual([]);
  });
});

describe('useSetMessageTtl', () => {
  it('calls the RPC with the conversation and seconds, and throws its error', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null });
    const { result } = renderHook(() => useSetMessageTtl('c1'));
    await act(() => result.current.setTtl(604800));
    expect(rpc).toHaveBeenCalledWith('set_conversation_message_ttl', {
      p_conversation: 'c1',
      p_seconds: 604800,
    });
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'message_ttl_admin_only' } });
    await expect(act(() => result.current.setTtl(null))).rejects.toBeTruthy();
  });
});
