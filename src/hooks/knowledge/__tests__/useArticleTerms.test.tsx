import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eligibleArticleTermMetadata, useArticleTerms } from '../useArticleTerms';

const mock = vi.hoisted(() => ({
  user: { id: 'fixture-reader' },
  loading: false,
  requests: [] as Array<{
    table: string;
    columns: string;
    ids: string[];
    filters: Record<string, unknown>;
  }>,
  rows: [] as Array<Record<string, unknown>>,
  assignments: [] as Array<Record<string, unknown>>,
  parents: [] as Array<Record<string, unknown>>,
  labels: [] as Array<Record<string, unknown>>,
  failAssignments: false,
  lateMetadata: undefined as Promise<unknown> | undefined,
}));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: mock.user, loading: mock.loading }),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: () => {
      throw new Error('Child source RPC must never be invoked');
    },
    from: (table: string) => {
      let columns = '';
      let ids: string[] = [];
      let key = '';
      const filters: Record<string, unknown> = {};
      const q = {
        select(value: string) {
          columns = value;
          return q;
        },
        in(column: string, values: string[]) {
          key = column;
          ids = values;
          return q;
        },
        eq(column: string, value: unknown) {
          filters[column] = value;
          return q;
        },
        order() {
          return q;
        },
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
          return q.abortSignal(new AbortController().signal).then(resolve, reject);
        },
        abortSignal: async (signal: AbortSignal) => {
          mock.requests.push({ table, columns, ids: [...ids], filters: { ...filters } });
          if (/description|source_url|long_description/i.test(columns))
            throw new Error('Child content request');
          if (table === 'tag_category_assignments' && mock.failAssignments)
            return { data: null, error: new Error('fixture category failure') };
          if (table === 'unified_tags' && !columns.includes(',name,') && mock.lateMetadata) {
            const pending = mock.lateMetadata;
            mock.lateMetadata = undefined;
            return pending;
          }
          if (signal.aborted) throw new Error('aborted');
          const input =
            table === 'tag_category_assignments'
              ? mock.assignments
              : table === 'tag_categories'
                ? mock.parents
                : columns.includes(',name,')
                  ? mock.labels
                  : mock.rows;
          return {
            data: input.filter(
              (row) =>
                ids.includes(String(row[key])) &&
                Object.entries(filters).every(([k, v]) => row[k] === v),
            ),
            error: null,
          };
        },
      };
      return q;
    },
  },
}));

const row = (id: string, slug: string, fields: Record<string, unknown> = {}) => ({
  id,
  slug,
  status: 'active',
  is_adult: false,
  is_sensitive: false,
  restoration_review_required: false,
  publication_role: 'article',
  knowledge_published_at: null,
  verification_status: 'reviewed',
  entity_kind: 'concept',
  updated_at: 'fixture-v1',
  ...fields,
});
const category = (tag_id: string, name = 'Health', parent_id: string | null = null) => ({
  tag_id,
  category_id: 'category-' + tag_id,
  tag_categories: { id: 'category-' + tag_id, name, parent_id },
});
const wrapper = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
};
const labelRequests = () =>
  mock.requests.filter((r) => r.table === 'unified_tags' && r.columns.includes(',name,'));
beforeEach(() => {
  mock.user = { id: 'fixture-reader' };
  mock.loading = false;
  mock.requests = [];
  mock.failAssignments = false;
  mock.lateMetadata = undefined;
  mock.rows = [
    row('safe', 'big-spoon'),
    row('parent-adult', 'cuddler'),
    row('flag-adult', 'cuddle-top', { is_adult: true }),
    row('missing-parent', 'cuddlee'),
    row('legacy', 'middle-spoon'),
    row('sensitive-unreviewed', 'little-spoon', {
      is_sensitive: true,
      verification_status: 'unverified',
    }),
    row('unknown', 'cuddle-switch', { is_adult: null }),
  ];
  mock.assignments = [
    category('safe'),
    category('parent-adult', 'Unfamiliar leaf', 'adult-parent'),
    category('flag-adult'),
    category('missing-parent', 'Unfamiliar leaf', 'missing'),
    category('legacy'),
    category('sensitive-unreviewed'),
    category('unknown'),
  ];
  mock.parents = [{ id: 'adult-parent', name: 'Sex & Kink' }];
  mock.labels = mock.rows.map((r) => ({ ...r, name: 'Synthetic ' + r.id }));
});

describe('related term links only', () => {
  it('waits for confirmed age and auth state and never probes an unresolved reader', async () => {
    mock.loading = true;
    const { result, rerender } = renderHook(
      ({ checking }) => useArticleTerms('cuddling', false, checking),
      {
        initialProps: { checking: true },
        wrapper: wrapper(),
      },
    );
    expect(result.current.ready).toBe(false);
    expect(mock.requests).toEqual([]);
    mock.loading = false;
    rerender({ checking: true });
    expect(mock.requests).toEqual([]);
    rerender({ checking: false });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.map((x) => x.id)).toEqual(['safe']);
  });

  it('holds explicit adult leaves, absent assignments, invalid publication and restoration', () => {
    const candidates = [
      row('adult-leaf', 'synthetic-adult'),
      row('absent-assignment', 'synthetic-absent'),
      row('draft', 'synthetic-draft', {
        publication_role: 'utility',
        knowledge_published_at: null,
      }),
      row('restoring', 'synthetic-restoring', { restoration_review_required: true }),
      row('sensitive-unknown', 'synthetic-unknown', { is_sensitive: null }),
      row('valid', 'synthetic-valid'),
    ] as Parameters<typeof eligibleArticleTermMetadata>[0];
    const categories = [
      category('adult-leaf', 'Positions'),
      category('draft'),
      category('restoring'),
      category('sensitive-unknown'),
      category('valid'),
    ];
    expect(eligibleArticleTermMetadata(candidates, categories, [], false).map((x) => x.id)).toEqual(
      ['valid'],
    );
  });

  it('checks flag, child and parent categories, missing metadata, legacy cases and sensitive state before labels', async () => {
    const { result } = renderHook(() => useArticleTerms('cuddling', false, false), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([
      { id: 'safe', slug: 'big-spoon', name: 'Synthetic safe' },
    ]);
    expect(labelRequests()).toHaveLength(1);
    expect(labelRequests()[0].ids).toEqual(['safe']);
    expect(
      mock.requests.every((r) => !/description|source_url|long_description/i.test(r.columns)),
    ).toBe(true);
  });

  it('requires complete category metadata even after affirmation, preserving other protected source checks', async () => {
    const { result } = renderHook(() => useArticleTerms('cuddling', true, false), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.map((x) => x.id)).toEqual([
      'safe',
      'parent-adult',
      'flag-adult',
      'legacy',
    ]);
    expect(labelRequests()[0].ids).not.toContain('missing-parent');
    expect(labelRequests()[0].ids).not.toContain('sensitive-unreviewed');
  });

  it('fails closed when assignments cannot be read or the label version drifts', async () => {
    mock.failAssignments = true;
    const first = renderHook(() => useArticleTerms('cuddling', false, false), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(first.result.current.isError).toBe(true));
    expect(labelRequests()).toEqual([]);
    first.unmount();
    mock.failAssignments = false;
    mock.labels[0] = { ...mock.labels[0], updated_at: 'fixture-v2' };
    const second = renderHook(() => useArticleTerms('cuddling', false, false), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(second.result.current.isSuccess).toBe(true));
    expect(second.result.current.data).toEqual([]);
  });

  it('does not continue a stale metadata request after the account or age scope changes', async () => {
    let release!: (value: unknown) => void;
    mock.lateMetadata = new Promise((resolve) => {
      release = resolve;
    });
    const { result, rerender } = renderHook(
      ({ affirmed }) => useArticleTerms('cuddling', affirmed, false),
      {
        initialProps: { affirmed: true },
        wrapper: wrapper(),
      },
    );
    await waitFor(() => expect(mock.requests).toHaveLength(1));
    mock.user = { id: 'different-reader' };
    rerender({ affirmed: false });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.map((x) => x.id)).toEqual(['safe']);
    const count = mock.requests.length;
    await act(async () => release({ data: mock.rows, error: null }));
    expect(mock.requests).toHaveLength(count);
    expect(result.current.data?.map((x) => x.id)).toEqual(['safe']);
  });
});
