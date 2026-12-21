import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * /events drops an automatic city whose upcoming count is 0. A failed count
 * used to be returned as 0, which swapped a city that has events for every
 * city. A failed count must fail the query, never read as zero.
 */
const result = vi.hoisted(() => ({
  value: { count: null as number | null, error: null as unknown },
}));

vi.mock('@/integrations/supabase/client', () => {
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'is', 'eq', 'gte', 'lte']) chain[m] = () => chain;
  chain.then = (resolve: (v: unknown) => unknown) => resolve(result.value);
  return { supabase: { from: () => chain } };
});

import { useEventWindowCounts } from '../useEventWindowCounts';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('useEventWindowCounts — errors are not zero', () => {
  it('fails instead of reporting 0 upcoming when the count errors', async () => {
    result.value = { count: null, error: { message: 'statement timeout' } };
    const { result: hook } = renderHook(() => useEventWindowCounts('Berlin'), { wrapper });
    await waitFor(() => expect(hook.current.isError).toBe(true));
    expect(hook.current.data).toBeUndefined();
  });

  it('reports a real zero (positive control)', async () => {
    result.value = { count: 0, error: null };
    const { result: hook } = renderHook(() => useEventWindowCounts('Council Bluffs'), { wrapper });
    await waitFor(() => expect(hook.current.isSuccess).toBe(true));
    expect(hook.current.data?.upcoming).toBe(0);
  });
});
