import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  mutateRpc: vi.fn(),
  from: vi.fn(),
  pickEntities: vi.fn(),
  getSession: vi.fn(),
}));
vi.mock('@/lib/guidePickAdapters', () => ({ fetchPickEntities: mocks.pickEntities }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'staff' } }),
}));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedSupabase: { rpc: mocks.rpc },
  untypedRpc: mocks.mutateRpc,
  untypedFrom: mocks.from,
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { auth: { getSession: mocks.getSession } },
}));
vi.mock('@/hooks/useSearchIntelligence', () => ({
  callSearchIntelligence: vi.fn(),
  createTagFromProposal: vi.fn(),
}));
import {
  useAdminReview,
  useAdminReviewSummary,
  useReviewMachineActivity,
  useReviewDecision,
  useSelectedReviewItem,
  type ReviewItem,
} from '../useAdminReview';
import {
  useVenueBundles,
  useVenueBundle,
  useVenueBundleActions,
  type VenueBundle,
  type VenueBundleMember,
} from '../useVenueBundles';
import { useReviewCase } from '../useReviewCase';
import { useReviewProposalGroup } from '../useReviewProposalGroup';
import { prefetchInitialReviewLanding } from '@/initialRoute';
import { getAppQueryClient } from '@/utils/queryOptimizations';

function Wrapper({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
describe('review requests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAppQueryClient().clear();
    sessionStorage.clear();
  });
  afterEach(() => vi.useRealTimers());
  it.each([
    ['/admin/content', ''],
    ['/admin', '?scope=ready'],
    ['/admin', '?view=automation'],
  ])('skips entry prefetch for %s%s', async (pathname, search) => {
    await prefetchInitialReviewLanding(pathname, search);
    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('skips a session that still needs MFA', async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: 'staff', factors: [{ status: 'verified' }] } } },
      error: null,
    });
    await prefetchInitialReviewLanding('/admin', '');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('shares the entry-prefetched landing request with the mounted queue', async () => {
    const client = getAppQueryClient();
    const page = { items: [], sources: [], total: 0, updated_at: '2026-12-16T00:00:00Z' };
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: 'staff' } } },
      error: null,
    });
    mocks.rpc.mockReturnValue({
      abortSignal: vi.fn().mockResolvedValue({ data: page, error: null }),
    });
    const prefetch = prefetchInitialReviewLanding('/admin', '');
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1));
    const { result } = renderHook(
      () => useAdminReview({ queues: null, search: '', scope: 'human', sort: 'priority', page: 1 }),
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    await prefetch;
    await waitFor(() => expect(result.current.data).toEqual(page));
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
      'get_admin_review_grouped_worklist',
    ]);
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({ p_per_page: 10 });
  });
  it('shows usable landing rows while the rest of the same page loads', async () => {
    const items = Array.from({ length: 16 }, (_, id) => ({
      id: String(id),
      queue_type: 'review-group',
    }));
    const page = { items, sources: [], total: items.length, updated_at: '2026-12-16T00:00:00Z' };
    mocks.rpc.mockImplementation((_name: string, { p_per_page }: { p_per_page: number }) => ({
      abortSignal: vi.fn().mockResolvedValue({
        data: { ...page, items: items.slice(0, p_per_page) },
        error: null,
      }),
    }));
    const { result } = renderHook(
      () => useAdminReview({ queues: null, search: '', scope: 'human', sort: 'priority', page: 1 }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.data?.items).toHaveLength(10));
    expect(result.current.pageComplete).toBe(false);
    expect(mocks.rpc.mock.calls).toHaveLength(1);
    await waitFor(() => expect(result.current.data?.items).toHaveLength(16), { timeout: 3000 });
    expect(result.current.pageComplete).toBe(true);
    expect(mocks.rpc.mock.calls.map(([, args]) => args.p_per_page)).toEqual([10, 50]);
  });
  it('keeps the first rows and retries the full page after a background timeout', async () => {
    const items = Array.from({ length: 16 }, (_, id) => ({
      id: String(id),
      queue_type: 'review-group',
    }));
    const page = { items, sources: [], total: items.length, updated_at: '2026-12-16T00:00:00Z' };
    let failFull = true;
    mocks.rpc.mockImplementation((_name: string, { p_per_page }: { p_per_page: number }) => ({
      abortSignal: vi
        .fn()
        .mockResolvedValue(
          p_per_page === 50 && failFull
            ? { data: null, error: { code: '57014', message: 'Statement timeout' } }
            : { data: { ...page, items: items.slice(0, p_per_page) }, error: null },
        ),
    }));
    const { result } = renderHook(
      () => useAdminReview({ queues: null, search: '', scope: 'human', sort: 'priority', page: 1 }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 3000 });
    expect(result.current.error).toMatchObject({ code: '57014' });
    expect(result.current.data?.items).toHaveLength(10);
    expect(result.current.pageComplete).toBe(false);
    failFull = false;
    await act(async () => {
      await result.current.refetch();
    });
    await waitFor(() => expect(result.current.data?.items).toHaveLength(16));
    expect(result.current.isError).toBe(false);
    expect(result.current.pageComplete).toBe(true);
    expect(mocks.rpc.mock.calls.at(-1)?.[1]).toMatchObject({ p_per_page: 50 });
  });
  it.each([
    ['worklist', false],
    ['worklist', true],
    ['summary', false],
    ['summary', true],
  ] as const)(
    'bounds a slow grouped %s read before falling back (fetch rejects: %s)',
    async (mode, rejects) => {
      vi.useFakeTimers();
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const page = { items: [], sources: [], total: 0, updated_at: '2026-12-16T00:00:00Z' };
      const grouped = `get_admin_review_grouped_${mode}`;
      const native =
        mode === 'worklist' ? 'get_admin_review_worklist' : 'get_admin_review_work_summary';
      const budget = mode === 'worklist' ? 5_500 : 2_000;
      let groupedSignal: AbortSignal | undefined;
      let nativeSignal: AbortSignal | undefined;
      mocks.rpc.mockImplementation((name: string) => ({
        abortSignal: (signal: AbortSignal) => {
          if (name !== grouped) {
            nativeSignal = signal;
            return Promise.resolve({ data: page, error: null });
          }
          groupedSignal = signal;
          return new Promise((resolve, reject) =>
            signal.addEventListener(
              'abort',
              () =>
                rejects
                  ? reject(new DOMException('Aborted', 'AbortError'))
                  : resolve({
                      data: null,
                      error: { code: '', message: 'AbortError' },
                    }),
              { once: true },
            ),
          );
        },
      }));
      const { result } = renderHook(
        () =>
          mode === 'worklist'
            ? useAdminReview({ queues: null, search: '', scope: 'human', sort: 'age', page: 1 })
            : useAdminReviewSummary(),
        {
          wrapper: ({ children }) => (
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
          ),
        },
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(budget - 1);
      });
      expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([grouped]);
      expect(groupedSignal?.aborted).toBe(false);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2);
      });
      expect(result.current.isSuccess).toBe(true);
      expect(groupedSignal?.aborted).toBe(true);
      expect(nativeSignal?.aborted).toBe(false);
      expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([grouped, native]);
      const worklistRetry = client.getQueryData<number>([
        'admin-review-grouped-read-retry-at',
        'staff',
      ]);
      if (mode === 'worklist') expect(worklistRetry).toBe(0);
      else expect(worklistRetry).toBeUndefined();
      const summaryRetry = client.getQueryData<number>([
        'admin-review-grouped-summary-retry-at',
        'staff',
      ]);
      if (mode === 'summary') expect(summaryRetry).toBeGreaterThan(Date.now() + 4 * 60_000);
      else expect(summaryRetry).toBeUndefined();
    },
  );
  it.each(['worklist', 'summary'] as const)(
    'does not fall back or start cooldown when a grouped %s read is cancelled',
    async (mode) => {
      vi.useFakeTimers();
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      let captured: AbortSignal | undefined;
      mocks.rpc.mockReturnValue({
        abortSignal: (signal: AbortSignal) => {
          captured = signal;
          return new Promise((_resolve, reject) =>
            signal.addEventListener(
              'abort',
              () => reject(new DOMException('Aborted', 'AbortError')),
              { once: true },
            ),
          );
        },
      });
      renderHook(
        () =>
          mode === 'worklist'
            ? useAdminReview({ queues: null, search: '', scope: 'human', sort: 'age', page: 1 })
            : useAdminReviewSummary(),
        {
          wrapper: ({ children }) => (
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
          ),
        },
      );
      await act(async () => {
        await client.cancelQueries();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_501);
      });
      expect(captured?.aborted).toBe(true);
      expect(mocks.rpc).toHaveBeenCalledTimes(1);
      expect(sessionStorage.length).toBe(0);
      expect(client.getQueryData(['admin-review-grouped-read-retry-at', 'staff'])).toBeUndefined();
      expect(
        client.getQueryData(['admin-review-grouped-summary-retry-at', 'staff']),
      ).toBeUndefined();
    },
  );
  it('opens a fallback row as its full group and reuses the loaded details', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const row = {
      id: '00000000-0000-0000-0000-000000000001',
      queue_type: 'tags',
      meta: {},
    } as ReviewItem;
    const group = {
      item: { ...row, id: 'group', queue_type: 'review-group' },
      spec: { kind: 'tags' },
      fingerprint: 'current',
      members: [row],
    };
    mocks.mutateRpc.mockResolvedValue({ data: group, error: null });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const selection = renderHook(() => useSelectedReviewItem(`tags:${row.id}`, null, true, row), {
      wrapper,
    });
    await waitFor(() => expect(selection.result.current.data).toEqual(group.item));
    expect(selection.result.current.members).toEqual(group.members);
    const detail = renderHook(() => useReviewProposalGroup('group'), { wrapper });
    await waitFor(() => expect(detail.result.current.data).toEqual(group));
    expect(mocks.mutateRpc).toHaveBeenCalledExactlyOnceWith('get_admin_review_group_for_item', {
      p_queue_type: 'tags',
      p_item_id: row.id,
    });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('shares a direct case link with the detail panel and refreshes both on retry', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const id = '00000000-0000-4000-8000-000000000001';
    const item = { id, queue_type: 'review-case', meta: {} };
    const data = { id, item, fingerprint: 'current', members: [] };
    const updated = { ...data, item: { ...item, title: 'Updated' } };
    mocks.mutateRpc.mockResolvedValue({ data, error: null });
    const read = vi
      .fn()
      .mockResolvedValueOnce({ data, error: null })
      .mockResolvedValue({ data: updated, error: null });
    mocks.rpc.mockReturnValue({ abortSignal: read });
    const link = renderHook(() => useSelectedReviewItem('review-case:' + id, null, true), {
      wrapper,
    });
    await waitFor(() => expect(link.result.current.data).toEqual(item));
    const panel = renderHook(() => useReviewCase(id), { wrapper });
    await waitFor(() => expect(panel.result.current.data).toEqual(data));
    expect(mocks.mutateRpc).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('get_admin_review_case_details', {
      p_case_id: id,
    });
    await act(async () => {
      await panel.result.current.refetch();
    });
    await waitFor(() => expect(link.result.current.data).toEqual(updated.item));
    expect(read).toHaveBeenCalledTimes(2);
  });
  it('marks the saved record stale without fetching its outgoing panel', async () => {
    const client = new QueryClient();
    const key = ['review-case-details', 'staff', 'case'];
    client.setQueryData(key, {});
    mocks.mutateRpc.mockResolvedValue({ data: { ok: true }, error: null });
    const { result } = renderHook(
      () => {
        useReviewCase('case');
        return useReviewDecision();
      },
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    const item = {
      id: 'source',
      queue_type: 'event-quality',
      meta: { review_case: { id: 'case', family: 'record', fingerprint: 'f' } },
    } as unknown as ReviewItem;
    await act(async () => {
      await result.current.mutateAsync({ item, action: 'approve' });
    });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it.each([1, 2])(
    'only skips detail reload when linking the entire bundle (events=%i)',
    async (events) => {
      const client = new QueryClient();
      const bundle = { name_key: 'club', city_id: 'city', events } as VenueBundle;
      const next = { ...bundle, city_id: 'other', events: 1 };
      const key = ['venue-bundles', 'staff', '', null, 1];
      client.setQueryData(key, { items: [bundle, next], total: 2, events_total: events + 1 });
      client.setQueryData(['venue-bundle', 'staff', 'club', 'city', ''], {});
      mocks.mutateRpc.mockResolvedValue({
        data: { ok: true, linked: ['event'], failed: [], remaining: [] },
        error: null,
      });
      mocks.rpc.mockReturnValue({ abortSignal: () => new Promise(() => {}) });
      const { result } = renderHook(
        () => {
          useVenueBundles('', null, 1);
          useVenueBundle(bundle, '');
          return useVenueBundleActions();
        },
        {
          wrapper: ({ children }) => (
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
          ),
        },
      );
      await act(async () => {
        await result.current.link.mutateAsync({
          bundle,
          venueId: 'v',
          members: [{ event_id: 'event', updated_at: 'date' } as VenueBundleMember],
        });
      });
      expect(client.getQueryData(key)).toEqual(
        events === 1
          ? { items: [next], total: 1, events_total: 1 }
          : { items: [bundle, next], total: 2, events_total: 3 },
      );
      expect(mocks.rpc.mock.calls.map(([fn]) => fn)).toEqual(
        events === 1
          ? ['get_admin_review_venue_bundles']
          : ['get_admin_review_venue_bundles', 'get_admin_review_venue_bundle'],
      );
    },
  );
  it.each([true, false])(
    'refreshes open group details only when save fails (success=%s)',
    async (success) => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const id = '00000000-0000-4000-8000-000000000001';
      const item = { id, queue_type: 'review-group', meta: {} } as ReviewItem;
      const group = { item, fingerprint: 'current', members: [] };
      const detailKey = ['review-proposal-group', 'staff', id];
      client.setQueryData(detailKey, group);
      mocks.mutateRpc
        .mockResolvedValueOnce(
          success
            ? { data: { ok: true }, error: null }
            : { data: null, error: { message: 'Evidence changed' } },
        )
        .mockResolvedValue({ data: group, error: null });
      mocks.rpc.mockReturnValue({
        abortSignal: vi.fn().mockResolvedValue({ data: group, error: null }),
      });
      const { result } = renderHook(
        () => {
          useSelectedReviewItem('review-group:' + id, null, true);
          useReviewProposalGroup(id);
          return useReviewDecision();
        },
        {
          wrapper: ({ children }) => (
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
          ),
        },
      );
      await act(async () => {
        const save = result.current.mutateAsync({
          item,
          action: 'approve',
          payload: { proposal_group: { fingerprint: 'current', selected: ['tags:one'] } },
        });
        if (success) await save;
        else await expect(save).rejects.toThrow('Evidence changed');
      });
      if (success) {
        expect(mocks.mutateRpc).toHaveBeenCalledTimes(1);
        expect(mocks.rpc).not.toHaveBeenCalled();
        expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);
      } else {
        // The failed save is followed by one check whether the group is still open.
        expect(mocks.mutateRpc.mock.calls.map(([fn]) => fn)).toEqual([
          'decide_admin_review_group',
          'get_admin_review_status',
        ]);
        expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('get_admin_review_group_details', {
          p_group_id: id,
        });
      }
      client.clear();
    },
  );
  it('removes all resolved fallback siblings after a grouped decision', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const first = { id: 'one', queue_type: 'tags', meta: {} } as ReviewItem;
    const second = { id: 'two', queue_type: 'tags', meta: {} } as ReviewItem;
    const other = { id: 'other', queue_type: 'tags', meta: {} } as ReviewItem;
    const item = { ...first, id: 'group', queue_type: 'review-group' };
    client.setQueryData(['review-proposal-group', 'staff', 'group'], { members: [first, second] });
    const pageKey = ['admin-review', 'staff', { page: 1 }];
    client.setQueryData(pageKey, { items: [first, second, other], total: 3 });
    mocks.mutateRpc.mockResolvedValue({ data: { ok: true }, error: null });
    const { result } = renderHook(() => useReviewDecision(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await act(async () => {
      await result.current.mutateAsync({
        item,
        action: 'approve',
        payload: { proposal_group: { fingerprint: 'current', selected: ['tags:one'] } },
      });
    });
    expect(client.getQueryData(pageKey)).toMatchObject({ items: [other], total: 1 });
  });
  it('loads only the visible workspace and fetches missing automation data after a queue page', async () => {
    const page = { items: [], sources: [], total: 0, updated_at: '2026-12-16T00:00:00Z' };
    mocks.rpc.mockImplementation((name: string) => ({
      abortSignal: vi.fn().mockResolvedValue({
        data:
          name === 'get_admin_review_grouped_summary'
            ? { ...page, machine_decided_24h: 23, source_health: [] }
            : page,
        error: null,
      }),
    }));
    const { result, rerender } = renderHook(
      ({ automation }) => ({
        queue: useAdminReview(
          { queues: null, search: '', scope: 'human', sort: 'age', page: 1 },
          !automation,
        ),
        machine: useReviewMachineActivity(automation),
      }),
      { wrapper: Wrapper, initialProps: { automation: false } },
    );
    await waitFor(() => expect(result.current.queue.isSuccess).toBe(true));
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
      'get_admin_review_grouped_worklist',
    ]);
    rerender({ automation: true });
    await waitFor(() => expect(result.current.machine.data?.decided24h).toBe(23));
    rerender({ automation: false });
    await waitFor(() => expect(result.current.queue.isSuccess).toBe(true));
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
      'get_admin_review_grouped_worklist',
      'get_admin_review_grouped_summary',
    ]);
  });
  it('does not load queue rows on an initial automation visit', async () => {
    mocks.rpc.mockReturnValue({
      abortSignal: vi.fn().mockResolvedValue({
        data: { updated_at: '2026-12-16T00:00:00Z', machine_decided_24h: 3, source_health: [] },
        error: null,
      }),
    });
    const { result } = renderHook(
      () => ({
        queue: useAdminReview(
          { queues: null, search: '', scope: 'human', sort: 'age', page: 1 },
          false,
        ),
        machine: useReviewMachineActivity(true),
      }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.machine.data?.decided24h).toBe(3));
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('get_admin_review_grouped_summary');
  });
  it('recovers summary timeouts without taking the grouped worklist offline', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const summary = {
      updated_at: '2026-12-16T00:00:00Z',
      machine_decided_24h: 3,
      source_health: [],
    };
    mocks.rpc.mockImplementation((name: string) => ({
      abortSignal: vi
        .fn()
        .mockResolvedValue(
          name === 'get_admin_review_grouped_summary'
            ? { data: null, error: { code: '57014', message: 'Statement timeout' } }
            : { data: { ...summary, items: [] }, error: null },
        ),
    }));
    const { result } = renderHook(() => useReviewMachineActivity(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.data?.decided24h).toBe(3));
    expect(
      client.getQueryData<number>(['admin-review-grouped-summary-retry-at', 'staff']),
    ).toBeGreaterThan(Date.now() + 4 * 60_000);
    await act(async () => {
      await result.current.refetch();
    });
    const { result: worklist } = renderHook(
      () => useAdminReview({ queues: null, search: '', scope: 'human', sort: 'age', page: 1 }),
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    await waitFor(() => expect(worklist.current.isSuccess).toBe(true));
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
      'get_admin_review_grouped_summary',
      'get_admin_review_work_summary',
      'get_admin_review_work_summary',
      'get_admin_review_grouped_worklist',
    ]);
  });
  it('cancels an unfinished queue request when switching to automation', async () => {
    let captured: AbortSignal | undefined;
    mocks.rpc.mockReturnValue({
      abortSignal: (signal: AbortSignal) => {
        captured = signal;
        return new Promise(() => {});
      },
    });
    const { rerender } = renderHook(
      ({ enabled }) =>
        useAdminReview({ queues: null, search: '', scope: 'human', sort: 'age', page: 1 }, enabled),
      { wrapper: Wrapper, initialProps: { enabled: true } },
    );
    await waitFor(() => expect(captured).toBeDefined());
    rerender({ enabled: false });
    await waitFor(() => expect(captured?.aborted).toBe(true));
  });
  it('does not repeat summary timeouts through the global retry policy', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: 3, retryDelay: 0 } } });
    mocks.rpc.mockReturnValue({
      abortSignal: vi.fn().mockResolvedValue({
        data: null,
        error: { code: '57014', message: 'Statement timeout' },
      }),
    });
    const { result } = renderHook(() => useReviewMachineActivity(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ code: '57014' });
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
      'get_admin_review_grouped_summary',
      'get_admin_review_work_summary',
    ]);
  });
  it('does not fall back after a summary permission refusal', async () => {
    mocks.rpc.mockReturnValue({
      abortSignal: vi.fn().mockResolvedValue({
        data: null,
        error: { code: '42501', message: 'Staff access required' },
      }),
    });
    const { result } = renderHook(() => useReviewMachineActivity(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ code: '42501' });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('get_admin_review_grouped_summary');
  });
  it('opens the full content group from an old suggestion bookmark', async () => {
    const group = { id: 'group', queue_type: 'review-group', meta: {} };
    mocks.mutateRpc.mockImplementation(async (name: string) => ({
      data:
        name === 'get_admin_review_item'
          ? { id: '00000000-0000-0000-0000-000000000001', queue_type: 'tags', meta: {} }
          : { item: group },
      error: null,
    }));
    const { result } = renderHook(
      () => useSelectedReviewItem('tags:00000000-0000-0000-0000-000000000001', null, true),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.data).toEqual(group));
    expect(mocks.mutateRpc.mock.calls.map(([name]) => name)).toEqual([
      'get_admin_review_item',
      'get_admin_review_group_for_item',
    ]);
  });
  it('keeps queue readable while the grouping migration is still deploying', async () => {
    const page = { items: [], sources: [], total: 0, updated_at: '2026-12-16T00:00:00Z' };
    mocks.rpc.mockImplementation((name: string) => ({
      abortSignal: vi
        .fn()
        .mockResolvedValue(
          name === 'get_admin_review_grouped_worklist'
            ? { data: null, error: { code: 'PGRST202', message: 'New RPC not in schema cache' } }
            : { data: page, error: null },
        ),
    }));
    const { result } = renderHook(
      () => useAdminReview({ queues: null, search: '', scope: 'human', sort: 'age', page: 1 }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.data).toEqual(page));
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
      'get_admin_review_grouped_worklist',
      'get_admin_review_worklist',
    ]);
  });
  it('does not fall back after a real grouping read failure', async () => {
    mocks.rpc.mockReturnValue({
      abortSignal: vi.fn().mockResolvedValue({
        data: null,
        error: { code: '42501', message: 'Staff access required' },
      }),
    });
    const { result } = renderHook(
      () => useAdminReview({ queues: null, search: '', scope: 'human', sort: 'age', page: 1 }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ code: '42501' });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it.each(['worklist', 'summary'] as const)(
    'cancels a native %s fallback with its parent request',
    async (mode) => {
      vi.useFakeTimers();
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      let nativeSignal: AbortSignal | undefined;
      mocks.rpc.mockImplementation((name: string) => ({
        abortSignal: (signal: AbortSignal) => {
          if (name.includes('grouped'))
            return Promise.resolve({
              data: null,
              error: { code: '57014', message: 'Statement timeout' },
            });
          nativeSignal = signal;
          return new Promise((resolve) =>
            signal.addEventListener(
              'abort',
              () =>
                resolve({
                  data: null,
                  error: { code: '', message: 'AbortError' },
                }),
              { once: true },
            ),
          );
        },
      }));
      renderHook(
        () =>
          mode === 'worklist'
            ? useAdminReview({ queues: null, search: '', scope: 'human', sort: 'age', page: 1 })
            : useAdminReviewSummary(),
        {
          wrapper: ({ children }) => (
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
          ),
        },
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(nativeSignal?.aborted).toBe(false);
      await act(async () => {
        await client.cancelQueries();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_001);
      });
      expect(nativeSignal?.aborted).toBe(true);
      expect(mocks.rpc).toHaveBeenCalledTimes(2);
    },
  );
  it('keeps filters on timeout fallback and tries grouping again on the next page', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const page = { items: [], sources: [], total: 0, updated_at: '2026-12-16T00:00:00Z' };
    let groupedTimeout = true;
    mocks.rpc.mockImplementation((name: string) => ({
      abortSignal: vi.fn(() => {
        return Promise.resolve(
          name === 'get_admin_review_grouped_worklist' && groupedTimeout
            ? { data: null, error: { code: '57014', message: 'Statement timeout' } }
            : { data: page, error: null },
        );
      }),
    }));
    const { result, rerender } = renderHook(
      ({ search }) =>
        useAdminReview({ queues: ['tags'], search, scope: 'human', sort: 'age', page: 2 }),
      {
        initialProps: { search: 'first' },
        wrapper: ({ children }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    await waitFor(() => expect(result.current.data).toEqual(page));
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
      'get_admin_review_grouped_worklist',
      'get_admin_review_worklist',
    ]);
    expect(mocks.rpc.mock.calls[1][1]).toEqual({
      p_queue_types: ['tags'],
      p_search: 'first',
      p_scope: 'human',
      p_sort: 'age',
      p_page: 2,
      p_per_page: 50,
    });
    expect(client.getQueryData(['admin-review-grouped-read-retry-at', 'staff'])).toBe(0);
    groupedTimeout = false;
    rerender({ search: 'second' });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
      'get_admin_review_grouped_worklist',
      'get_admin_review_worklist',
      'get_admin_review_grouped_worklist',
    ]);
  });
  it.each(['worklist', 'summary'] as const)(
    'restores only the timed-out %s cooldown after a reload',
    async (mode) => {
      const page = { items: [], sources: [], total: 0, updated_at: '2026-12-16T00:00:00Z' };
      const grouped =
        mode === 'worklist'
          ? 'get_admin_review_grouped_worklist'
          : 'get_admin_review_grouped_summary';
      const native =
        mode === 'worklist' ? 'get_admin_review_worklist' : 'get_admin_review_work_summary';
      const otherGrouped =
        mode === 'worklist'
          ? 'get_admin_review_grouped_summary'
          : 'get_admin_review_grouped_worklist';
      let groupedTimeout = true;
      mocks.rpc.mockImplementation((name: string) => ({
        abortSignal: vi
          .fn()
          .mockResolvedValue(
            name === grouped && groupedTimeout
              ? { data: null, error: { code: '57014', message: 'Statement timeout' } }
              : { data: page, error: null },
          ),
      }));
      const useWorklist = () =>
        useAdminReview({ queues: null, search: '', scope: 'human', sort: 'priority', page: 1 });
      const useTimedOut = mode === 'worklist' ? useWorklist : useAdminReviewSummary;
      const first = renderHook(() => useTimedOut(), { wrapper: Wrapper });
      await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
      first.unmount();

      groupedTimeout = false;
      mocks.rpc.mockClear();
      const reloaded = renderHook(
        () => ({ queue: useWorklist(), summary: useAdminReviewSummary() }),
        {
          wrapper: Wrapper,
        },
      );
      await waitFor(() => {
        expect(reloaded.result.current.queue.isSuccess).toBe(true);
        expect(reloaded.result.current.summary.isSuccess).toBe(true);
      });
      expect(mocks.rpc.mock.calls.map(([name]) => name).sort()).toEqual(
        [native, otherGrouped].sort(),
      );
      reloaded.unmount();

      const retryKey = mode === 'worklist' ? 'grouped-read' : 'grouped-summary';
      sessionStorage.setItem(`admin-review-${retryKey}-retry-at:staff`, String(Date.now() - 1));
      mocks.rpc.mockClear();
      const expired = renderHook(() => useTimedOut(), { wrapper: Wrapper });
      await waitFor(() => expect(expired.result.current.isSuccess).toBe(true));
      expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([grouped]);
    },
  );
  it('surfaces native fallback timeouts without repeating expensive reads', async () => {
    mocks.rpc.mockReturnValue({
      abortSignal: vi.fn().mockResolvedValue({
        data: null,
        error: { code: '57014', message: 'Statement timeout' },
      }),
    });
    const { result } = renderHook(
      () => useAdminReview({ queues: null, search: '', scope: 'human', sort: 'age', page: 1 }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ code: '57014' });
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
      'get_admin_review_grouped_worklist',
      'get_admin_review_worklist',
    ]);
  });
  it('names queued guides and shares their batched records with the preview cache', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const guides = [
      {
        id: 'one',
        title: 'Berlin Pride route',
        intro_md: 'Route evidence',
        guide_sections: [
          { position: 1, body_md: 'Later section' },
          { position: 0, body_md: 'First section' },
        ],
        guide_picks: [
          {
            entity_type: 'event',
            entity_id: 'target',
            position: 0,
            rationale_md: 'Why this event',
            safety_note: 'Check access',
          },
          { entity_type: 'event', entity_id: 'orphan', is_orphaned: true },
        ],
      },
      { id: 'two', title: 'Clothing guide' },
    ];
    mocks.pickEntities.mockResolvedValue(
      new Map([['event:target', { name: 'Berlin Pride opening' }]]),
    );
    const page = {
      items: guides.map((guide) => ({
        id: guide.id,
        queue_type: 'content',
        entity_table: 'guides',
        entity_id: guide.id,
        title: 'guides content',
      })),
      sources: [],
      updated_at: '2026-12-15T00:00:00Z',
    };
    mocks.rpc.mockReturnValue({
      abortSignal: vi.fn().mockResolvedValue({ data: page, error: null }),
    });
    const inIds = vi
      .fn()
      .mockReturnValue({ abortSignal: vi.fn().mockResolvedValue({ data: guides, error: null }) });
    mocks.from.mockReturnValue({ select: vi.fn().mockReturnValue({ in: inIds }) });
    const { result } = renderHook(
      () =>
        useAdminReview({
          queues: ['content'],
          search: '',
          scope: 'all',
          sort: 'priority',
          page: 1,
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    await waitFor(() =>
      expect(result.current.data?.items.map((item) => item.title)).toEqual([
        'Berlin Pride route',
        'Clothing guide',
      ]),
    );
    expect(mocks.from).toHaveBeenCalledExactlyOnceWith('guides');
    expect(inIds).toHaveBeenCalledWith('id', ['one', 'two']);
    expect(client.getQueryData(['entity-preview', 'guides', 'one'])).toMatchObject({
      ...guides[0],
      review_sections: ['First section', 'Later section'],
      review_picks: [
        {
          name: 'Berlin Pride opening',
          rationale: 'Why this event',
          safety_note: 'Check access',
        },
      ],
    });
    expect(mocks.pickEntities).toHaveBeenCalledExactlyOnceWith([
      { entity_id: 'target', entity_type: 'event' },
    ]);
  });
  it('removes a saved decision immediately while preserving other queues and failed decisions', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const item = {
      id: 'pair',
      queue_type: 'dedup-review',
      meta: {},
    } as ReviewItem;
    const unrelated = { ...item, queue_type: 'feedback' };
    const key = ['admin-review', 'staff', { scope: 'human' }];
    client.setQueryData(key, { items: [item, unrelated], total: 2 });
    const { result } = renderHook(() => useReviewDecision(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    mocks.mutateRpc.mockResolvedValue({ data: { ok: true }, error: null });
    await act(() => result.current.mutateAsync({ item, action: 'approve' }));
    expect(client.getQueryData(key)).toMatchObject({
      items: [unrelated],
      total: 1,
    });
    mocks.mutateRpc.mockResolvedValue({
      data: null,
      error: { message: 'Refused' },
    });
    await act(async () => {
      await expect(
        result.current.mutateAsync({ item: unrelated, action: 'reject' }),
      ).rejects.toThrow('Refused');
    });
    expect(client.getQueryData(key)).toMatchObject({
      items: [unrelated],
      total: 1,
    });
  });
  it('loads sidebar counts without fetching or hydrating a queue page', async () => {
    const summary = {
      decisions_total: 12,
      all_total: 20,
      sources: [],
      updated_at: '2026-10-13T00:00:00Z',
    };
    const abortSignal = vi.fn().mockResolvedValue({ data: summary, error: null });
    mocks.rpc.mockReturnValue({ abortSignal });
    const { result } = renderHook(() => useAdminReviewSummary(), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.data).toEqual(summary));
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('get_admin_review_grouped_summary');
    expect(abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
  });
  it('cancels a queue request when its workspace unmounts', async () => {
    let captured: AbortSignal | undefined;
    mocks.rpc.mockReturnValue({
      abortSignal: (signal: AbortSignal) => {
        captured = signal;
        return new Promise(() => {});
      },
    });
    const { unmount } = renderHook(
      () =>
        useAdminReview({
          queues: null,
          search: '',
          scope: 'decisions',
          sort: 'priority',
          page: 1,
        }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(captured).toBeDefined());
    expect(captured?.aborted).toBe(false);
    unmount();
    expect(captured?.aborted).toBe(true);
  });
  it('shares queue totals with the sidebar without issuing a second request', async () => {
    const page = {
      items: [],
      total: 12,
      all_total: 20,
      decisions_total: 12,
      findings_total: 8,
      overdue_total: 2,
      safety_total: 1,
      sources: [],
      updated_at: '2026-10-13T00:00:00Z',
      page: 1,
      per_page: 50,
    };
    mocks.rpc.mockReturnValue({
      abortSignal: vi.fn().mockResolvedValue({ data: page, error: null }),
    });
    const { result } = renderHook(
      () => ({
        queue: useAdminReview({
          queues: null,
          search: '',
          scope: 'decisions',
          sort: 'priority',
          page: 1,
        }),
        sidebar: useAdminReviewSummary(false),
      }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.sidebar.data?.decisions_total).toBe(12));
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc.mock.calls[0][0]).toBe('get_admin_review_queue');
  });
  it('cancels a pending sidebar summary when entering the queue workspace', async () => {
    let captured: AbortSignal | undefined;
    mocks.rpc.mockReturnValue({
      abortSignal: (signal: AbortSignal) => {
        captured = signal;
        return new Promise(() => {});
      },
    });
    const { rerender } = renderHook(({ enabled }) => useAdminReviewSummary(enabled), {
      wrapper: Wrapper,
      initialProps: { enabled: true },
    });
    await waitFor(() => expect(captured).toBeDefined());
    rerender({ enabled: false });
    await waitFor(() => expect(captured?.aborted).toBe(true));
  });
  it('shares one summary request and keeps it alive while another consumer still needs it', async () => {
    let resolve: (value: unknown) => void = () => {};
    let captured: AbortSignal | undefined;
    mocks.rpc.mockReturnValue({
      abortSignal: (signal: AbortSignal) => {
        captured = signal;
        return new Promise((done) => {
          resolve = done;
        });
      },
    });
    const { result, rerender } = renderHook(
      ({ enabled }) => ({
        sidebar: useAdminReviewSummary(enabled),
        machine: useReviewMachineActivity(),
      }),
      { wrapper: Wrapper, initialProps: { enabled: true } },
    );
    await waitFor(() => expect(captured).toBeDefined());
    rerender({ enabled: false });
    expect(captured?.aborted).toBe(false);
    await act(async () =>
      resolve({
        data: {
          updated_at: '2026-12-14T00:00:00Z',
          machine_decided_24h: 23,
          machine_recent: [],
        },
        error: null,
      }),
    );
    await waitFor(() => expect(result.current.machine.data?.decided24h).toBe(23));
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('get_admin_review_grouped_summary');
  });
  it('keeps machine evidence when an older summary finishes after a newer queue page', async () => {
    let resolve: (value: unknown) => void = () => {};
    const page = {
      items: [],
      total: 7,
      all_total: 20,
      decisions_total: 12,
      findings_total: 8,
      overdue_total: 2,
      safety_total: 1,
      sources: [],
      updated_at: '2026-12-14T12:00:02Z',
      human_total: 7,
      page: 1,
      per_page: 50,
    };
    mocks.rpc.mockImplementation((name: string) => ({
      abortSignal: () =>
        name === 'get_admin_review_grouped_summary'
          ? new Promise((done) => {
              resolve = done;
            })
          : Promise.resolve({ data: page, error: null }),
    }));
    const { result } = renderHook(
      () => ({
        queue: useAdminReview({
          queues: null,
          search: '',
          scope: 'human',
          sort: 'priority',
          page: 1,
        }),
        machine: useReviewMachineActivity(),
      }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.queue.data?.human_total).toBe(7));
    await act(async () =>
      resolve({
        data: {
          ...page,
          updated_at: '2026-12-14T12:00:01Z',
          human_total: 6,
          machine_decided_24h: 23,
          machine_recent: [
            { at: '2026-12-14', source: 'event', outcome: 'approved', note: 'Verified' },
          ],
          source_health: [],
        },
        error: null,
      }),
    );
    await waitFor(() => expect(result.current.machine.data?.decided24h).toBe(23));
    expect(result.current.queue.summary?.human_total).toBe(7);
    expect(result.current.machine.data?.recent).toHaveLength(1);
  });
});
