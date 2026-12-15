import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const insertSpy = vi.fn().mockResolvedValue({ error: null });

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: vi.fn(() => ({ insert: insertSpy })),
  },
}));

import { useSignupFunnel } from '../useSignupFunnel';

describe('useSignupFunnel', () => {
  beforeEach(() => {
    insertSpy.mockClear();
    window.sessionStorage.clear();
    window.history.replaceState({}, '', '/auth');
  });

  it('emits an event with the right shape and a stable session id', async () => {
    const { result } = renderHook(() => useSignupFunnel());
    const sid = result.current.sessionId;
    expect(sid).toMatch(/^[0-9a-f-]{36}$/);

    await act(async () => {
      await result.current.emit('step_started', { step: 2, provider: 'email' });
    });

    expect(insertSpy).toHaveBeenCalledWith({
      session_id: sid,
      event: 'step_started',
      step: 2,
      provider: 'email',
      metadata: {},
    });
  });

  it('reset() rotates the session id', async () => {
    const { result } = renderHook(() => useSignupFunnel());
    const first = result.current.sessionId;
    act(() => result.current.reset());
    // sessionId on the returned object is captured at hook init; new session id
    // applies to subsequent emits via the ref. Verify storage was cleared.
    expect(window.sessionStorage.getItem('qg:signup:session_id')).not.toBe(first);
  });

  it('carries an allowlisted entry source through signup and OAuth return', async () => {
    window.history.replaceState({}, '', '/auth?mode=signup&source=home_hero');
    const { result } = renderHook(() => useSignupFunnel());
    await result.current.emit('signup_landing_view');
    window.history.replaceState({}, '', '/auth/callback');
    await result.current.emit('signup_completed', { provider: 'apple', metadata: { step: 3 } });
    expect(insertSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        event: 'signup_completed',
        metadata: { source: 'home_hero', step: 3 },
      }),
    );
    act(() => result.current.reset());
    expect(window.sessionStorage.getItem('qg:signup:source')).toBeNull();
  });

  it('does not record arbitrary source values', async () => {
    window.history.replaceState({}, '', '/auth?source=someone%40example.com');
    const { result } = renderHook(() => useSignupFunnel());
    await result.current.emit('signup_landing_view');
    expect(insertSpy).toHaveBeenLastCalledWith(expect.objectContaining({ metadata: {} }));
  });

  it('still emits when session storage is unavailable', async () => {
    window.history.replaceState({}, '', '/auth?source=auth_dialog');
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      const { result } = renderHook(() => useSignupFunnel());
      await result.current.emit('signup_landing_view');
      expect(insertSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ metadata: { source: 'auth_dialog' } }),
      );
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });
});
