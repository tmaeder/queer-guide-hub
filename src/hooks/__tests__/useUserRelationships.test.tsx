import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'me' } }),
}));

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock('@/integrations/supabase/client', () => {
  const handler: ProxyHandler<object> = {
    get: (_t, p) => (p === 'then' ? undefined : (..._a: unknown[]) => new Proxy(() => {}, handler)),
    apply: () => new Proxy(() => {}, handler),
  };
  return {
    supabase: {
      from: () => new Proxy(() => {}, handler),
    },
  };
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

import { useUserRelationships } from '../useUserRelationships';

describe('useUserRelationships', () => {
  it('should return expected shape', () => {
    const { result } = renderHook(() => useUserRelationships(), { wrapper: makeWrapper() });
    expect(result.current).toHaveProperty('relationships');
    expect(result.current).toHaveProperty('loading');
    expect(typeof result.current.addFriend).toBe('function');
    expect(typeof result.current.blockUser).toBe('function');
    expect(typeof result.current.getRelationshipStatus).toBe('function');
    expect(typeof result.current.getFriends).toBe('function');
  });

  it('should start with empty relationships', () => {
    const { result } = renderHook(() => useUserRelationships(), { wrapper: makeWrapper() });
    expect(result.current.relationships).toEqual([]);
  });
});
