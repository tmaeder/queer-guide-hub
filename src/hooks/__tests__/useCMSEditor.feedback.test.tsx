/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
const { insert } = vi.hoisted(() => ({ insert: vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'submitter' } }) }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));
vi.mock('@/integrations/supabase/untyped', async () => ({
  untypedFrom: (await import('@/integrations/supabase/client')).supabase.from,
  untypedRpc: vi.fn(async () => ({ data: null, error: null })),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        upsert: () => chain,
        insert: (data: unknown) => {
          insert(data);
          return chain;
        },
        single: async () => ({
          data: {
            id: 'feedback-id',
            content_type: 'feedback',
            feedback_status: 'new',
            submitted_by: 'submitter',
          },
          error: null,
        }),
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return chain;
    },
  },
}));
vi.mock('@/config/contentTypeRegistry', async () => {
  const { feedbackContentType } = await import('@/config/contentTypes/feedback');
  return { getContentType: () => feedbackContentType };
});
import { useCMSEditor } from '../useCMSEditor';
it('creates feedback with ownership and no phantom timestamps', async () => {
  const { result } = renderHook(() =>
    useCMSEditor({
      contentType: 'feedback',
      itemId: null,
      initialValues: { content_type: 'feedback' },
    }),
  );
  let saved = false;
  await act(async () => {
    saved = await result.current.save();
  });
  expect(result.current.state.errors).toEqual({});
  expect(saved).toBe(true);
  expect(insert).toHaveBeenCalledWith({
    content_type: 'feedback',
    feedback_status: 'new',
    submitted_by: 'submitter',
  });
});
