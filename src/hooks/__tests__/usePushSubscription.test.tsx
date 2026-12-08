/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const { invoke } = vi.hoisted(() => ({
  invoke: vi.fn().mockResolvedValue({ data: { publicKey: 'BPubKey' }, error: null }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));

import { usePushSubscription } from '../usePushSubscription';

describe('usePushSubscription', () => {
  it('returns shape', () => {
    const { result } = renderHook(() => usePushSubscription());
    expect(typeof result.current.subscribe).toBe('function');
    expect(typeof result.current.unsubscribe).toBe('function');
  });

  it('loads the VAPID key from push-dispatcher when the build has none', async () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: new Promise(() => {}) },
    });
    (window as unknown as { PushManager: unknown }).PushManager = function () {};
    const { result } = renderHook(() => usePushSubscription());
    await waitFor(() => expect(result.current.supported).toBe(true));
    expect(invoke).toHaveBeenCalledWith('push-dispatcher', { method: 'GET' });
  });
});
