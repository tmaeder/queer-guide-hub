/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));

import { usePersonalitiesByProfession } from '../usePageFetchers';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => rpc.mockReset());

describe('usePersonalitiesByProfession', () => {
  it('queries canonical membership while keeping the recorded occupation for display', async () => {
    const people = [{ id: '1', name: 'Example Journalist', profession: 'Freelance Journalist' }];
    rpc.mockResolvedValue({ data: people, error: null });
    const { result } = renderHook(() => usePersonalitiesByProfession('Journalist'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpc).toHaveBeenCalledWith('get_public_profession_people', {
      p_profession: 'Journalist',
    });
    expect(result.current.data).toEqual(people);
  });

  it('retains the public API fallback when the route has no profession parameter', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const { result } = renderHook(() => usePersonalitiesByProfession(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpc).toHaveBeenCalledWith('get_public_profession_people', { p_profession: undefined });
  });
});
