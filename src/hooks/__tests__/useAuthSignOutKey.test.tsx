import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

let authCallback: ((event: string, session: unknown) => void) | null = null;

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      onAuthStateChange: vi.fn((cb: (event: string, session: unknown) => void) => {
        authCallback = cb;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
      updateUser: vi.fn().mockResolvedValue({ error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      signUp: vi.fn(),
      signInWithPassword: vi.fn(),
      signInWithOAuth: vi.fn(),
      signOut: vi.fn(),
      resend: vi.fn(),
      resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
      startAutoRefresh: vi.fn(),
      stopAutoRefresh: vi.fn(),
      mfa: {
        listFactors: vi.fn().mockResolvedValue({ data: { all: [] } }),
      },
    },
    functions: { invoke: vi.fn() },
    from: vi.fn(() => ({
      select: () => ({
        eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }),
      }),
    })),
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
  },
}));

const e2ee = vi.hoisted(() => ({
  forgetDevice: vi.fn(async () => undefined),
  clearSessionKeys: vi.fn(),
}));
vi.mock('@/lib/e2ee/session', () => e2ee);

import { AuthProvider, useAuth } from '../useAuth';

const wrapper = ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>;
const session = { user: { id: 'u-1', email: 'a@b.c', factors: [] }, access_token: 'x.e30.y' };

beforeEach(() => {
  vi.clearAllMocks();
  authCallback = null;
});

async function signedIn() {
  const hook = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(authCallback).not.toBeNull());
  act(() => authCallback!('SIGNED_IN', session));
  await waitFor(() => expect(hook.result.current.user?.id).toBe('u-1'));
  return hook;
}

// Erasing the message key on every sign-out made each sign-in look like a new
// device to every contact. It is now the shared-computer choice only.
describe('signOut and the message key', () => {
  it('keeps the key when the member says this is their own device', async () => {
    const { result } = await signedIn();
    await act(() => result.current.signOut({ forgetDevice: false }));
    expect(e2ee.forgetDevice).not.toHaveBeenCalled();
    expect(e2ee.clearSessionKeys).toHaveBeenCalledWith('u-1');
  });

  it('erases it on a shared computer, and by default (deletion, 2FA prompt)', async () => {
    const { result } = await signedIn();
    await act(() => result.current.signOut({ forgetDevice: true }));
    expect(e2ee.forgetDevice).toHaveBeenCalledWith('u-1');
    e2ee.forgetDevice.mockClear();
    await act(() => result.current.signOut());
    expect(e2ee.forgetDevice).toHaveBeenCalledWith('u-1');
  });

  it('requestSignOut asks first instead of signing out', async () => {
    const { result } = await signedIn();
    act(() => result.current.requestSignOut());
    expect(e2ee.forgetDevice).not.toHaveBeenCalled();
    expect(e2ee.clearSessionKeys).not.toHaveBeenCalled();
  });
});
