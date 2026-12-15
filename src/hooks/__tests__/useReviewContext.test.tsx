import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import type { PropsWithChildren } from 'react';
import type { ReviewItem } from '../useAdminReview';

const state = vi.hoisted(() => ({
  calls: [] as Array<{ table: string; field: string; id: unknown }>,
  failRelated: false,
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'reviewer' } }) }));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedRpc: vi.fn(),
  untypedFrom: (table: string) => {
    let field = '';
    let id: unknown;
    const query = {
      select: () => query,
      eq: (key: string, value: unknown) => {
        field = key;
        id = value;
        return query;
      },
      abortSignal: () => query,
      maybeSingle: async () => {
        state.calls.push({ table, field, id });
        if (state.failRelated && table === 'milestones' && id === 'other')
          return { error: { message: 'Could not load counterpart' }, data: null };
        return {
          data:
            table === 'profiles' ? { display_name: `Member ${id}` } : { name: `${table} ${id}` },
          error: null,
        };
      },
    };
    return query;
  },
}));
import { useReviewContext } from '../useReviewContext';
import { useEntityData } from '../useTriageDetail';

beforeEach(() => {
  state.calls = [];
  state.failRelated = false;
});
function mount(item: ReviewItem) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(({ reviewItem }) => useReviewContext(reviewItem), {
    initialProps: { reviewItem: item },
    wrapper,
  });
}
it('loads the applicant through public profile fields and separates requests to the same group', async () => {
  const item = {
    queue_type: 'group-requests',
    entity_table: 'community_groups',
    entity_id: 'group',
    meta: { applicant_id: 'one' },
  } as unknown as ReviewItem;
  const { result, rerender } = mount(item);
  await waitFor(() =>
    expect(result.current.data?.related?.record?.display_name).toBe('Member one'),
  );
  rerender({ reviewItem: { ...item, meta: { applicant_id: 'two' } } });
  await waitFor(() =>
    expect(result.current.data?.related?.record?.display_name).toBe('Member two'),
  );
  expect(state.calls).toContainEqual({ table: 'profiles', field: 'user_id', id: 'two' });
});
it.each([
  ['tag-merges', 'unified_tags', { duplicate_id: 'other' }],
  ['milestone-duplicates', 'milestones', { milestone_id_2: 'other' }],
] as const)('loads both sides of %s', async (queue_type, entity_table, meta) => {
  const { result } = mount({
    queue_type,
    entity_table,
    entity_id: 'current',
    meta,
  } as unknown as ReviewItem);
  await waitFor(() =>
    expect(result.current.data?.related?.record?.name).toBe(`${entity_table} other`),
  );
  expect(result.current.data?.record?.name).toBe(`${entity_table} current`);
});
it('reports a failed counterpart read instead of returning an incomplete comparison', async () => {
  state.failRelated = true;
  const { result } = mount({
    queue_type: 'milestone-duplicates',
    entity_table: 'milestones',
    entity_id: 'current',
    meta: { milestone_id_2: 'other' },
  } as unknown as ReviewItem);
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.error?.message).toBe('Could not load counterpart');
});
it.each([
  'venue',
  'event',
  'organization',
  'queer_villages',
  'marketplace_brands',
  'organizations',
  'hotels',
  'cms_content',
  'cms_pages',
  'guides',
  'unified_tags',
  'milestones',
  'community_groups',
])('loads the live %s record for legacy review proposals', async (entity_table) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(
    () => useEntityData({ entity_table, entity_id: 'current' } as ReviewItem),
    { wrapper },
  );
  const aliases: Record<string, string> = {
    venue: 'venues',
    event: 'events',
    organization: 'organizations',
  };
  const actualTable = aliases[entity_table] ?? entity_table;
  await waitFor(() => expect(result.current.data?.name).toBe(`${actualTable} current`));
});
