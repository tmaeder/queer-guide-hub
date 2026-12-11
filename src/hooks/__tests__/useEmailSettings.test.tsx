import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { DEFAULT_EMAIL_DELIVERY, useEmailDelivery } from '../useEmailSettings';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: api.invoke } },
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const gets = () => api.invoke.mock.calls.filter((c) => c[1]?.method === 'GET');
const saves = () =>
  api.invoke.mock.calls
    .filter((c) => c[1]?.body?.action === 'delivery_preferences')
    .map((c) => c[1].body);

beforeEach(() => {
  api.invoke.mockReset();
});

describe('useEmailDelivery', () => {
  it('saves each change, one at a time, carrying the version the last save returned', async () => {
    let version = 3;
    const resolvers: Array<() => void> = [];
    api.invoke.mockImplementation((_n, options) => {
      if (options?.method === 'GET') {
        return Promise.resolve({
          data: {
            subscription: null,
            delivery_preferences: { ...DEFAULT_EMAIL_DELIVERY, version },
          },
          error: null,
        });
      }
      return new Promise((resolve) => {
        resolvers.push(() => {
          version += 1;
          resolve({
            data: { delivery_preferences: { ...options.body, version } },
            error: null,
          });
        });
      });
    });
    const { result } = renderHook(() => useEmailDelivery(), { wrapper });
    await waitFor(() => expect(result.current.delivery.version).toBe(3));

    act(() => result.current.change({ dm_digest_enabled: true }));
    act(() => result.current.change({ trip_invites_enabled: true }));
    act(() => result.current.change({ group_mentions_enabled: true }));
    expect(saves()).toHaveLength(1);
    expect(result.current.status).toBe('saving');

    await act(async () => resolvers[0]());
    await waitFor(() => expect(saves()).toHaveLength(2));
    // The second save sends every change made while the first was running, with version 4.
    expect(saves()[1]).toMatchObject({
      dm_digest_enabled: true,
      trip_invites_enabled: true,
      group_mentions_enabled: true,
      version: 4,
    });
    await act(async () => resolvers[1]());
    await waitFor(() => expect(result.current.status).toBe('saved'));
    expect(result.current.delivery).toMatchObject({ group_mentions_enabled: true, version: 5 });
  });

  it('puts the switch back when a save fails', async () => {
    api.invoke.mockImplementation((_n, options) =>
      Promise.resolve(
        options?.method === 'GET'
          ? {
              data: { subscription: null, delivery_preferences: DEFAULT_EMAIL_DELIVERY },
              error: null,
            }
          : { data: null, error: new Error('offline') },
      ),
    );
    const { result } = renderHook(() => useEmailDelivery(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => result.current.change({ dm_digest_enabled: true }));
    expect(result.current.delivery.dm_digest_enabled).toBe(true);
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.delivery.dm_digest_enabled).toBe(false);
  });

  it('reloads after a conflict with another session', async () => {
    let calls = 0;
    api.invoke.mockImplementation((_n, options) => {
      if (options?.method === 'GET') {
        calls += 1;
        return Promise.resolve({
          data: {
            subscription: null,
            delivery_preferences: {
              ...DEFAULT_EMAIL_DELIVERY,
              trip_invites_enabled: calls > 1,
              version: calls,
            },
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: { context: { status: 409 } } });
    });
    const { result } = renderHook(() => useEmailDelivery(), { wrapper });
    await waitFor(() => expect(result.current.delivery.version).toBe(1));
    act(() => result.current.change({ dm_digest_enabled: true }));
    await waitFor(() => expect(result.current.status).toBe('conflict'));
    await waitFor(() => expect(gets()).toHaveLength(2));
    await waitFor(() =>
      expect(result.current.delivery).toMatchObject({
        dm_digest_enabled: false,
        trip_invites_enabled: true,
        version: 2,
      }),
    );
  });

  it('does not send quiet hours that start and end at the same hour', async () => {
    api.invoke.mockResolvedValue({
      data: { subscription: null, delivery_preferences: DEFAULT_EMAIL_DELIVERY },
      error: null,
    });
    const { result } = renderHook(() => useEmailDelivery(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => result.current.change({ quiet_hours_enabled: true, quiet_end: 22 }));
    expect(result.current.delivery.quiet_end).toBe(22);
    expect(saves()).toHaveLength(0);
  });
});
