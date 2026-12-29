import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import type { PropsWithChildren } from 'react';
import type { ReviewItem } from '../useAdminReview';

const state = vi.hoisted(() => ({
  calls: [] as Array<{ table: string; field: string; id: unknown }>,
  failRelated: false,
  rpc: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'reviewer' } }) }));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedRpc: state.rpc,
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
  state.rpc.mockReset();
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

it('loads only the exact public mapping scope and separates two snapshots of the same city', async () => {
  state.rpc.mockImplementation(async (_name: string, args: { p_review_id: string }) => ({
    data: {
      assessment: 'changed',
      original_count: 55,
      still_linked_count: args.p_review_id === 'first' ? 34 : 33,
      evidence_current: false,
    },
    error: null,
  }));
  const reviewItem = {
    id: 'first',
    queue_type: 'general-review',
    entity_id: 'same-city',
    entity_table: 'cities',
    meta: {
      review_type: 'city_link_conflict',
      details: {
        restricted: false,
        member_type: 'event',
        member_count: 55,
        reason: 'non settlement',
        evidence: 'first-evidence',
      },
    },
  } as unknown as ReviewItem;
  const { result, rerender } = mount(reviewItem);
  await waitFor(() => expect(result.current.data?.cityMappingScope?.still_linked_count).toBe(34));
  expect(state.rpc).toHaveBeenCalledWith('get_public_event_mapping_group_scope', {
    p_review_id: 'first',
    p_expected_evidence: 'first-evidence',
  });
  rerender({
    reviewItem: {
      ...reviewItem,
      id: 'second',
      meta: {
        ...reviewItem.meta,
        details: { ...(reviewItem.meta.details as object), evidence: 'second-evidence' },
      },
    },
  });
  await waitFor(() => expect(result.current.data?.cityMappingScope?.still_linked_count).toBe(33));
  expect(state.rpc).toHaveBeenCalledWith('get_public_event_mapping_group_scope', {
    p_review_id: 'second',
    p_expected_evidence: 'second-evidence',
  });
});
