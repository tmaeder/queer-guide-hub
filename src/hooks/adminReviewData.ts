import type { QueryClient } from '@tanstack/react-query';
import { untypedFrom, untypedSupabase } from '@/integrations/supabase/untyped';
import { isNonRetryableError } from '@/utils/queryOptimizations';
import type { ReviewFilters, ReviewPage } from './useAdminReview';

export type ReviewSummary = Pick<
  ReviewPage,
  | 'all_total'
  | 'decisions_total'
  | 'findings_total'
  | 'overdue_total'
  | 'safety_total'
  | 'sources'
  | 'updated_at'
  | 'ready_total'
  | 'research_total'
  | 'blocked_total'
  | 'case_total'
  | 'grouped_rows'
  | 'worklist_available'
  | 'worklist_as_of'
  | 'research_enabled'
  | 'human_total'
  | 'machine_decided_24h'
  | 'machine_recent'
  | 'source_health'
>;
// Shared landing scope for the review workspace: only the cases a person must decide.
// Sidebar counts use a separate summary RPC.
export const DEFAULT_REVIEW_SCOPE: ReviewFilters['scope'] = 'human';
/** Scopes served by get_admin_review_worklist (cases); the rest read raw source rows. */
export const WORKLIST_SCOPES: ReadonlyArray<ReviewFilters['scope']> = [
  'human',
  'ready',
  'research',
  'blocked',
];

const groupedRetryDurationMs = 5 * 60_000;
type GroupedRetryKey = readonly [name: string, userId: string | undefined];

function groupedRetryAt(client: QueryClient, key: GroupedRetryKey): number {
  const cached = client.getQueryData<number>(key);
  if (cached !== undefined) return cached;
  const [name, userId] = key;
  if (!userId) return 0;

  try {
    const stored = Number(sessionStorage.getItem(`${name}:${userId}`));
    const now = Date.now();
    return stored > now && stored <= now + groupedRetryDurationMs ? stored : 0;
  } catch {
    return 0;
  }
}

function saveGroupedRetryAt([name, userId]: GroupedRetryKey, retryAt: number) {
  if (!userId) return;
  try {
    const storageKey = `${name}:${userId}`;
    if (retryAt) sessionStorage.setItem(storageKey, String(retryAt));
    else sessionStorage.removeItem(storageKey);
  } catch {
    // Grouped reads still use their in-memory cooldown.
  }
}

// Leave time for the native read when grouped reads exceed the interactive budget.
async function readGroupedReview<T>(
  read: (signal: AbortSignal) => PromiseLike<T>,
  signal: AbortSignal,
  budgetMs = 2_000,
): Promise<T | null> {
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  const timeout = setTimeout(() => controller.abort(), budgetMs);
  try {
    const response = await read(controller.signal);
    signal.throwIfAborted();
    return controller.signal.aborted ? null : response;
  } catch (error) {
    signal.throwIfAborted();
    if (controller.signal.aborted) return null;
    throw error;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
  }
}

export const reviewPageSize = 50;
export const firstReviewRows = 10;

export function adminReviewOptions(
  qc: QueryClient,
  userId: string | undefined,
  filters: ReviewFilters,
  pageSize = reviewPageSize,
) {
  const key = ['admin-review', userId, filters];
  return {
    queryKey: pageSize === reviewPageSize ? key : [...key, pageSize],
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<ReviewPage> => {
      const args = {
        p_queue_types: filters.queues,
        p_search: filters.search || null,
        p_scope: filters.scope,
        p_sort: filters.sort,
        p_page: filters.page,
        p_per_page: pageSize,
      };
      const isWorklist = WORKLIST_SCOPES.includes(filters.scope);
      const workspace = isWorklist && filters.group;
      const groupedRetryKey = ['admin-review-grouped-read-retry-at', userId] as const;
      const useGrouped = isWorklist && Date.now() >= groupedRetryAt(qc, groupedRetryKey);
      const read = (readSignal: AbortSignal) =>
        untypedSupabase
          .rpc(
            isWorklist
              ? useGrouped
                ? 'get_admin_review_grouped_worklist'
                : 'get_admin_review_worklist'
              : 'get_admin_review_queue',
            args,
          )
          .abortSignal(readSignal);
      let response = workspace
        ? await untypedSupabase
            .rpc('review_workspace', {
              ...args,
              p_group: filters.group,
              p_content: filters.content || null,
              p_issue: filters.issue || null,
            })
            .abortSignal(signal)
        : useGrouped
          ? await readGroupedReview(read, signal, 5_500)
          : await read(signal);
      if (workspace && response?.error) {
        if (
          workspace !== 'record' ||
          filters.content ||
          filters.issue ||
          !['PGRST202', '57014'].includes(response.error.code)
        )
          throw Object.assign(new Error(response.error.message), { code: response.error.code });
        response = await read(signal);
      }
      if (!response || (useGrouped && ['PGRST202', '57014'].includes(response.error?.code ?? ''))) {
        const retryAt = Date.now() + groupedRetryDurationMs;
        // A timeout only defers grouping after a reload. The current page can
        // still try grouping on the next navigation unless the RPC is missing.
        qc.setQueryData(groupedRetryKey, response?.error?.code === 'PGRST202' ? retryAt : 0);
        saveGroupedRetryAt(groupedRetryKey, retryAt);
        response = await untypedSupabase.rpc('get_admin_review_worklist', args).abortSignal(signal);
      } else if (useGrouped && !response.error) {
        saveGroupedRetryAt(groupedRetryKey, 0);
      }
      const { data: rawData, error } = response;
      const data = rawData as ReviewPage | null;
      if (error) throw Object.assign(new Error(error.message), { code: error.code });
      if (!data) throw new Error('The review queue returned no data. Please retry.');
      const guideIds = data.items
        .filter(
          (item) =>
            item.queue_type === 'content' &&
            item.entity_table === 'guides' &&
            item.title === 'guides content' &&
            item.entity_id,
        )
        .map((item) => item.entity_id!);
      if (guideIds.length) {
        const [result, { hydrateReviewGuides }] = await Promise.all([
          untypedFrom('guides')
            .select('*,guide_picks(*),guide_sections(*)')
            .in('id', guideIds)
            .abortSignal(signal),
          import('@/hooks/useTriageDetail'),
        ]);
        if (result.error) throw new Error(result.error.message);
        const guides = new Map<string, Record<string, unknown>>();
        for (const guide of await hydrateReviewGuides(
          (result.data ?? []) as Record<string, unknown>[],
        )) {
          if (typeof guide.id !== 'string') continue;
          guides.set(guide.id, guide);
          qc.setQueryData(['entity-preview', 'guides', guide.id], guide);
        }
        data.items = data.items.map((item) => {
          const guide =
            item.entity_table === 'guides' && item.entity_id ? guides.get(item.entity_id) : null;
          return item.title === 'guides content' && typeof guide?.title === 'string'
            ? { ...item, title: guide.title }
            : item;
        });
      }
      qc.setQueryData<ReviewSummary>(['admin-review-summary', userId], (old) =>
        old && Date.parse(old.updated_at) > Date.parse(data.updated_at)
          ? old
          : {
              ...old,
              all_total: data.all_total,
              decisions_total: data.decisions_total,
              findings_total: data.findings_total,
              overdue_total: data.overdue_total,
              safety_total: data.safety_total,
              sources: data.sources,
              updated_at: data.updated_at,
              ready_total: data.ready_total ?? old?.ready_total,
              research_total: data.research_total ?? old?.research_total,
              blocked_total: data.blocked_total ?? old?.blocked_total,
              case_total: data.case_total ?? old?.case_total,
              grouped_rows: data.grouped_rows ?? old?.grouped_rows,
              worklist_available: data.worklist_available ?? old?.worklist_available,
              worklist_as_of: data.worklist_as_of ?? old?.worklist_as_of,
              research_enabled: data.research_enabled ?? old?.research_enabled,
              human_total: data.human_total ?? old?.human_total,
              source_health: data.source_health ?? old?.source_health,
            },
      );
      return data;
    },
    staleTime: 30_000,
    retry: (failureCount: number, error: Error) =>
      failureCount < 1 &&
      (error as Error & { code?: string }).code !== '57014' &&
      !isNonRetryableError(error),
    // The review worklist and queue snapshots are rebuilt every 10-15 min by cron;
    // polling every minute mostly re-read unchanged data on a CPU-bound database.
    refetchInterval: 5 * 60_000,
  };
}

export function prefetchAdminReviewLanding(qc: QueryClient, userId: string) {
  const filters: ReviewFilters = {
    queues: null,
    search: '',
    scope: DEFAULT_REVIEW_SCOPE,
    sort: 'priority',
    page: 1,
  };
  const fullKey = adminReviewOptions(qc, userId, filters).queryKey;
  if (qc.getQueryData(fullKey)) return Promise.resolve();
  return qc.prefetchQuery(adminReviewOptions(qc, userId, filters, firstReviewRows));
}

export async function fetchReviewSummary({
  signal,
  queryKey,
  client,
}: {
  signal: AbortSignal;
  queryKey: readonly unknown[];
  client: QueryClient;
}): Promise<ReviewSummary> {
  const userId = typeof queryKey[1] === 'string' ? queryKey[1] : undefined;
  const groupedRetryKey = ['admin-review-grouped-summary-retry-at', userId] as const;
  const useGrouped = Date.now() >= groupedRetryAt(client, groupedRetryKey);
  const read = (readSignal: AbortSignal) =>
    untypedSupabase
      .rpc(useGrouped ? 'get_admin_review_grouped_summary' : 'get_admin_review_work_summary')
      .abortSignal(readSignal);
  let response = useGrouped ? await readGroupedReview(read, signal) : await read(signal);
  if (!response || (useGrouped && ['PGRST202', '57014'].includes(response.error?.code ?? ''))) {
    const retryAt = Date.now() + groupedRetryDurationMs;
    client.setQueryData(groupedRetryKey, retryAt);
    saveGroupedRetryAt(groupedRetryKey, retryAt);
    response = await untypedSupabase.rpc('get_admin_review_work_summary').abortSignal(signal);
  } else if (useGrouped && !response.error) {
    saveGroupedRetryAt(groupedRetryKey, 0);
  }
  const { data, error } = response;
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  if (!data) throw new Error('The review summary returned no data.');
  const incoming = data as ReviewSummary;
  const cached = client.getQueryData<ReviewSummary>(queryKey);
  return cached && Date.parse(cached.updated_at) > Date.parse(incoming.updated_at)
    ? {
        ...incoming,
        ...cached,
        machine_decided_24h: incoming.machine_decided_24h ?? cached.machine_decided_24h,
        machine_recent: incoming.machine_recent ?? cached.machine_recent,
        source_health: incoming.source_health ?? cached.source_health,
      }
    : incoming;
}
