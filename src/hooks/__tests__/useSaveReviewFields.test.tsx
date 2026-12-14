/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const result = vi.hoisted(() => ({
  value: { data: [] as unknown[], error: null },
  update: vi.fn(),
  conditions: [] as unknown[][],
}));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedFrom: () => ({
    update: (patch: unknown) => {
      result.update(patch);
      const query = {
        eq: (...args: unknown[]) => {
          result.conditions.push(args);
          return query;
        },
        select: async () => result.value,
      };
      return query;
    },
  }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));
import { useSaveReviewFields } from '../useReviewContext';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

beforeEach(() => {
  result.update.mockClear();
  result.conditions = [];
});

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
  it('limits event changes to permitted fields and checks the loaded version', async () => {
    result.value = { data: [{ id: 'event' }], error: null };
    const { result: hook } = renderHook(
      () =>
        useSaveReviewFields('events', 'event', '2026-12-14T12:00:00Z', { description: 'Original' }),
      { wrapper },
    );
    hook.current.mutate({
      description: 'Source-supported description',
      data_source: 'forged',
      is_public: true,
    });
    await waitFor(() => expect(hook.current.isSuccess).toBe(true));
    expect(result.update).toHaveBeenCalledWith({
      description: 'Source-supported description',
      updated_at: expect.any(String),
    });
    expect(result.conditions).toEqual([
      ['id', 'event'],
      ['updated_at', '2026-12-14T12:00:00Z'],
      ['description', 'Original'],
    ]);
  });
  it('reports a version conflict instead of claiming a successful event save', async () => {
    result.value = { data: [], error: null };
    const { result: hook } = renderHook(
      () => useSaveReviewFields('events', 'event', '2026-12-14T12:00:00Z'),
      { wrapper },
    );
    hook.current.mutate({ description: 'Edited description' });
    await waitFor(() => expect(hook.current.error?.message).toContain('Record changed'));
    expect(hook.current.isSuccess).toBe(false);
  });
});
