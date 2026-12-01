/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const result = vi.hoisted(() => ({ value: { data: [] as unknown[], error: null } }));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedFrom: () => ({
    update: () => ({ eq: () => ({ select: async () => result.value }) }),
  }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));
import { useSaveReviewFields } from '../useReviewContext';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('useSaveReviewFields', () => {
  it('reports a save that RLS filtered to zero rows instead of reading as saved', async () => {
    result.value = { data: [], error: null };
    const { result: hook } = renderHook(() => useSaveReviewFields('personalities', 'p'), {
      wrapper,
    });
    hook.current.mutate({ description: 'x' });
    await waitFor(() => expect(hook.current.error?.message).toBe("You can't edit this record."));
  });
  it('succeeds when the row was updated', async () => {
    result.value = { data: [{ id: 'p' }], error: null };
    const { result: hook } = renderHook(() => useSaveReviewFields('personalities', 'p'), {
      wrapper,
    });
    hook.current.mutate({ description: 'x' });
    await waitFor(() => expect(hook.current.isSuccess).toBe(true));
  });
});
