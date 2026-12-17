import { useAuth } from '@/hooks/useAuth';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { untypedFrom, untypedRpc, untypedSupabase } from '@/integrations/supabase/untyped';
import type { TriageItem } from '@/hooks/useUnifiedTriageQueue';
import { callSearchIntelligence, createTagFromProposal } from '@/hooks/useSearchIntelligence';
import {
  cruiseSubmissionId,
  isCruiseSubmissionReview,
  isVenueMatchReview,
  isGroupedProposalSource,
} from '@/components/admin/review-workspace/reviewContracts';
import { parseTagProposal } from '@/components/admin/search-intelligence/tagProposal';
import { hydrateReviewGuides } from '@/hooks/useTriageDetail';
import { isNonRetryableError } from '@/utils/queryOptimizations';
import type { ReviewProposalGroup } from '@/hooks/useReviewProposalGroup';

export interface ReviewItem extends TriageItem {
  source_label: string;
  risk: 'routine' | 'integrity' | 'safety';
  overdue: boolean;
  sla_hours?: number | null;
  public_impact: boolean;
  can_reopen: boolean;
  /** Why a person is asked (worklist rows only). Null/absent = a machine may decide it. */
  human_reason?: HumanReason | null;
  /** Researched suggestion from admin_review_recommendations, attached by the worklist RPC. */
  research_recommendation?: ResearchRecommendation | null;
}
export interface ResearchRecommendation {
  recommendation: 'approve' | 'reject';
  reason: string;
  evidence: { url?: string; quote?: string }[];
  /** Values the decision should submit, e.g. fields to fill. */
  payload: Record<string, unknown>;
}
/** Mirrors api_private.admin_review_human_reason(); the server decides, the UI only labels. */
export type HumanReason =
  | 'personality_duplicate'
  | 'namesake'
  | 'safety_notes'
  | 'accessibility'
  | 'moderation'
  | 'brand_ownership'
  | 'personality_publication'
  | 'conflict'
  | 'machine_failed'
  | 'geography_country'
  | 'safety';
export interface MachineDecision {
  at: string;
  source: string;
  outcome: string;
  note: string;
}
export interface ReviewSource {
  key: string;
  label: string;
  count: number;
  overdue: number;
  risk: ReviewItem['risk'];
  can_reopen: boolean;
  can_bulk?: boolean;
}
export interface ReviewSourceHealth {
  source_key: string;
  label: string;
  cases: number;
  needs_you: number;
  ready: number;
  researching: number;
  blocked: number;
  overdue: number;
  oldest_at: string;
  next_attempt_at: string | null;
  blockers: { reason: string; cases: number }[];
}
export interface ReviewPage {
  items: ReviewItem[];
  total: number;
  all_total: number;
  /**
   * Rows where a human decision exists. `all_total` also counts machine detector output
   * ("this field is empty"), which is 84% of the queue and has no decision to make -- see
   * admin_review_finding_codes. Label a figure "decisions" only if it came from here.
   */
  decisions_total: number;
  findings_total: number;
  overdue_total: number;
  safety_total: number;
  sources: ReviewSource[];
  page: number;
  per_page: number;
  updated_at: string;
  ready_total?: number;
  research_total?: number;
  blocked_total?: number;
  case_total?: number;
  grouped_rows?: number;
  worklist_available?: boolean;
  worklist_as_of?: string | null;
  research_enabled?: boolean;
  /** Cases a person must decide (scope 'human'). */
  human_total?: number;
  /** Summary RPC only: rows machines closed in the last 24 hours. */
  machine_decided_24h?: number;
  machine_recent?: MachineDecision[];
  source_health?: ReviewSourceHealth[];
}
export interface ReviewFilters {
  queues: string[] | null;
  search: string;
  scope:
    | 'human'
    | 'ready'
    | 'research'
    | 'blocked'
    | 'all'
    | 'decisions'
    | 'safety'
    | 'overdue'
    | 'public';
  sort: 'priority' | 'age' | 'confidence';
  page: number;
}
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

const reviewPageSize = 50;
const firstReviewRows = 10;

function adminReviewOptions(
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
      let response = useGrouped ? await readGroupedReview(read, signal, 5_500) : await read(signal);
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
        const result = await untypedFrom('guides')
          .select('*,guide_picks(*),guide_sections(*)')
          .in('id', guideIds)
          .abortSignal(signal);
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

export function useAdminReview(filters: ReviewFilters, enabled = true) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [loadFullPage, setLoadFullPage] = useState(false);
  const landing =
    filters.scope === DEFAULT_REVIEW_SCOPE &&
    filters.sort === 'priority' &&
    filters.page === 1 &&
    filters.queues === null &&
    !filters.search;
  const fullOptions = adminReviewOptions(qc, user?.id, filters);
  const initialOptions = adminReviewOptions(qc, user?.id, filters, firstReviewRows);
  const active = enabled && !!user?.id;
  const full = useQuery({
    ...fullOptions,
    enabled: active && (!landing || loadFullPage || !!qc.getQueryData(fullOptions.queryKey)),
  });
  const initial = useQuery({
    ...initialOptions,
    enabled: active && landing && !full.data,
  });
  const showingInitial = landing && !full.data;
  const query = showingInitial
    ? initial.data && full.isError
      ? {
          ...full,
          data: initial.data,
          dataUpdatedAt: initial.dataUpdatedAt,
          isLoadingError: false as const,
          isRefetchError: true as const,
        }
      : initial
    : full;
  const pageComplete =
    !showingInitial ||
    (initial.data !== undefined &&
      initial.data.items.length >= Math.min(initial.data.total, reviewPageSize));
  useEffect(() => {
    if (!active || !showingInitial || !initial.data || pageComplete || loadFullPage) return;
    // Give first-page reads priority before fetching the rest in the background.
    const timer = window.setTimeout(() => setLoadFullPage(true), 750);
    return () => window.clearTimeout(timer);
  }, [active, initial.data, loadFullPage, pageComplete, showingInitial]);

  const summary = useQuery<ReviewSummary>({
    queryKey: ['admin-review-summary', user?.id],
    queryFn: fetchReviewSummary,
    enabled: false,
    staleTime: Infinity,
  });
  useEffect(() => {
    if (!enabled) {
      const key = ['admin-review', user?.id, filters];
      for (const queryKey of [key, [...key, firstReviewRows]]) {
        const request = qc.getQueryCache().find({ queryKey, exact: true });
        if (request?.state.fetchStatus === 'fetching' && !request.isActive())
          void qc.cancelQueries({ queryKey, exact: true });
      }
    }
  }, [enabled, user?.id, filters, qc]);
  return {
    ...query,
    isFetching: query.isFetching || full.isFetching,
    refetch: !pageComplete && initial.data ? full.refetch : query.refetch,
    pageComplete,
    summary: summary.data ?? query.data,
  };
}
export interface ReviewDecision {
  item: ReviewItem;
  action: 'approve' | 'reject' | 'reopen';
  notes?: string;
  confirm?: boolean;
  payload?: Record<string, unknown>;
}
export async function decideReview({
  item,
  action,
  notes,
  confirm,
  payload: rawPayload,
}: ReviewDecision) {
  if (item.queue_type === 'review-group') {
    const group = rawPayload?.proposal_group as
      | { fingerprint?: string; selected?: string[]; reviewed_values?: Record<string, string> }
      | undefined;
    if (!group?.fingerprint || !Array.isArray(group.selected) || action === 'reopen')
      throw new Error('Review the current suggestions before saving.');
    const { proposal_group: _group, ...payload } = rawPayload ?? {};
    const { data, error } = await untypedRpc<{ ok?: boolean; error?: string }>(
      'decide_admin_review_group',
      {
        p_group_id: item.id,
        p_fingerprint: group.fingerprint,
        p_selected: group.selected,
        p_action: action,
        p_payload: payload,
        p_reviewed_values: group.reviewed_values ?? {},
      },
    );
    if (error) throw new Error(error.message);
    if (!data?.ok || data.error) throw new Error(data?.error || 'Grouped decision was not saved.');
    return;
  }
  if (rawPayload?.event_location) {
    const reviewCase = item.meta?.review_case as
      { id?: string; fingerprint?: string; family?: string } | undefined;
    if (action !== 'approve' || !(isVenueMatchReview(item) || reviewCase?.family === 'venue'))
      throw new Error('This review cannot match an event location.');
    const location = rawPayload.event_location as {
      kind?: string;
      location_id?: string;
      fields?: Record<string, unknown>;
      new_location?: Record<string, unknown>;
    };
    const { data, error } = await untypedRpc<{ ok?: boolean; error?: string }>(
      'admin_review_match_event_location',
      {
        p_queue_type: reviewCase?.id ? 'review-case' : item.queue_type,
        p_item_id: reviewCase?.id ?? item.id,
        p_expected_updated_at: rawPayload.expected_updated_at,
        p_kind: location.kind,
        p_location_id: location.location_id ?? null,
        p_fields: location.fields ?? {},
        p_new_location: location.new_location ?? null,
        p_case_id: reviewCase?.id ?? null,
        p_fingerprint: reviewCase?.fingerprint ?? null,
        p_member_ids: rawPayload.member_ids ?? null,
      },
    );
    if (error) throw new Error(error.message);
    if (!data?.ok || data.error) throw new Error(data?.error || 'Location approval was not saved.');
    if (!reviewCase?.id)
      await untypedRpc('reconcile_admin_review_cases', {
        p_queue_type: item.queue_type,
        p_item_ids: [item.id],
      }).catch(() => undefined);
    return;
  }
  // "Neither is a venue" (dedup venue pair): archive both rows through the audited,
  // reversible non-venue path BEFORE the pair is closed, so a failure leaves the
  // pair open rather than closed with live fake venues behind it.
  const {
    archive_venues: archiveVenues,
    share_operator: shareOperator,
    ...payload
  } = rawPayload ?? {};
  // "Two businesses, one operator": both venues under one business record. The
  // first venue's record is reused (or created) and the second is linked to it.
  if (Array.isArray(shareOperator) && shareOperator.length === 2) {
    const { data: orgId, error } = await untypedRpc<string>('promote_entity_to_organization', {
      p_entity_type: 'venue',
      p_entity_id: shareOperator[0],
    });
    if (error || !orgId) throw new Error(error?.message || 'Could not create the business record.');
    const link = await untypedRpc('link_organization_entity', {
      p_org_id: orgId,
      p_entity_type: 'venue',
      p_entity_id: shareOperator[1],
    });
    if (link.error) throw new Error(link.error.message);
  }
  if (Array.isArray(archiveVenues)) {
    for (const venueId of archiveVenues) {
      const { data, error } = await untypedRpc<{
        ok?: boolean;
        error?: string;
        hint?: string;
      }>('decide_venue_nonvenue', {
        p_venue_id: venueId,
        p_confirm: true,
        p_note: notes ?? null,
      });
      if (error) throw new Error(error.message);
      if (!data?.ok) throw new Error(data?.hint || data?.error || 'Could not archive the venue.');
    }
  }
  if (action === 'approve' && isCruiseSubmissionReview(item)) {
    // A cruise is taken over, not merely approved: one transaction creates or
    // completes the event and saves its itinerary (accept_cruise_submission).
    if (!payload?.cruise_data)
      throw new Error('Choose the target event and resolve every port before taking over.');
    const submissionId = cruiseSubmissionId(item);
    const { error } = await untypedRpc('accept_cruise_submission', {
      p_submission_id: submissionId,
      p_event_id: (payload.cruise_event_id as string | null) ?? null,
      p_data: payload.cruise_data,
    });
    if (error) throw new Error(error.message);
    await untypedRpc('reconcile_admin_review_cases', {
      p_queue_type: 'submissions',
      p_item_ids: [submissionId],
    }).catch(() => undefined);
    return;
  }
  const caseInfo = item.meta?.review_case as { id?: string; fingerprint?: string } | undefined;
  if (caseInfo?.id && !['ai-suggestions', 'tag-enrichment'].includes(item.queue_type)) {
    const { data, error } = await untypedRpc<{ ok?: boolean; error?: string }>(
      'decide_admin_review_case',
      {
        p_case_id: caseInfo.id,
        p_fingerprint: caseInfo.fingerprint,
        p_action: action,
        p_notes: notes || null,
        p_confirm: confirm ?? false,
        p_payload: payload ?? {},
      },
    );
    if (error) throw new Error(error.message);
    if (!data?.ok || data.error) throw new Error(data?.error || 'The case decision was not saved.');
    return;
  }
  if (['ai-suggestions', 'tag-enrichment'].includes(item.queue_type)) {
    if (action === 'reopen') throw new Error('This decision cannot be undone.');
    if (
      action === 'approve' &&
      item.entity_table === 'unified_tags' &&
      item.meta.suggestion_type === 'description'
    ) {
      const { data, error } = await untypedRpc<{ ok?: boolean; error?: string }>(
        'admin_review_apply_tag_description',
        {
          p_id: item.id,
          p_expected_entity_id: item.entity_id,
          p_expected_proposal: item.meta.proposed_value,
          p_expected_current: item.meta.current_value ?? null,
          p_expected_notes: item.meta.review_notes ?? null,
          p_notes: notes || null,
        },
      );
      if (error) throw new Error(error.message);
      if (!data?.ok || data.error)
        throw new Error(data?.error || 'Description approval was not saved.');
      return;
    }
    const proposal = parseTagProposal({
      suggestion_type: String(item.meta.suggestion_type ?? ''),
      entity_id: item.entity_id,
      proposed_value: item.meta.proposed_value,
    });
    let createdId: string | undefined;
    if (action === 'approve' && proposal) {
      const created = await createTagFromProposal(proposal.name);
      if (!created.success) throw new Error(created.error);
      createdId = created.data.id;
    }
    const result = await callSearchIntelligence<{
      status: string;
      review_notes?: string;
    }>(`suggestions/${item.id}`, {
      method: 'PATCH',
      body: {
        status: action === 'reject' ? 'rejected' : createdId ? 'applied' : 'approved',
        review_notes: notes || (createdId ? `Created tag ${createdId}` : undefined),
      },
    });
    if (!result.success) throw new Error(result.error);
    if (action === 'approve' && result.data.status !== 'applied') {
      throw new Error(
        result.data.review_notes ||
          'Approved, but the change was not applied. The item remains available for retry.',
      );
    }
    if (caseInfo?.id) {
      // The source service has already confirmed the application. A cache
      // reconciliation failure must not report that durable write as failed;
      // the scheduled reconciler retries it independently.
      await untypedRpc('reconcile_admin_review_cases', {
        p_queue_type: item.queue_type,
        p_item_ids: [item.id],
      }).catch(() => undefined);
    }
    return;
  }
  const venueMatch = action === 'approve' && isVenueMatchReview(item);
  if (venueMatch && (!payload?.venue_id || !payload?.expected_updated_at))
    throw new Error('Compare and select a current catalogue venue before linking.');
  const { data, error } = await untypedRpc<{ ok?: boolean; error?: string }>(
    venueMatch ? 'admin_review_link_event_venue' : 'admin_review_action',
    {
      p_queue_type: item.queue_type,
      p_item_id: item.id,
      ...(venueMatch
        ? {
            p_venue_id: payload!.venue_id,
            p_expected_updated_at: payload!.expected_updated_at,
          }
        : {
            p_action: action,
            p_confirm: confirm ?? false,
            p_payload: payload ?? {},
          }),
      p_notes: notes || null,
    },
  );
  if (error) throw new Error(error.message);
  if (!data?.ok || data.error)
    throw new Error(data?.error || 'The decision was not saved. Please retry.');
  if (action !== 'reopen')
    await untypedRpc('reconcile_admin_review_cases', {
      p_queue_type: item.queue_type,
      p_item_ids: [item.id],
    }).catch(() => undefined);
}
export function useReviewDecision() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: decideReview,
    onSuccess: async (_, { item, action }) => {
      const reviewCase = item.meta?.review_case as { family?: string } | undefined;
      if (action === 'reopen' || reviewCase?.family === 'artwork') return;
      // Stop an older response from putting the saved decision back in the list.
      await qc.cancelQueries({ queryKey: ['admin-review'] });
      const group =
        item.queue_type === 'review-group'
          ? qc.getQueryData<ReviewProposalGroup>(['review-proposal-group', user?.id, item.id])
          : undefined;
      const resolved = new Set(
        [item, ...(group?.members ?? [])].map((row) => `${row.queue_type}:${row.id}`),
      );
      qc.setQueriesData<ReviewPage>({ queryKey: ['admin-review'] }, (page) => {
        if (!page) return page;
        const items = page.items.filter((row) => !resolved.has(`${row.queue_type}:${row.id}`));
        if (items.length === page.items.length) return page;
        return {
          ...page,
          items,
          total: Math.max(0, page.total - (page.items.length - items.length)),
        };
      });
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['admin-review'] });
      void qc.invalidateQueries({ queryKey: ['admin-review-item'] });
      void qc.invalidateQueries({ queryKey: ['review-context'] });
      void qc.invalidateQueries({ queryKey: ['venue-match-review'] });
      void qc.invalidateQueries({ queryKey: ['review-case-details'] });
      void qc.invalidateQueries({ queryKey: ['review-proposal-group'] });
      void qc.invalidateQueries({ queryKey: ['admin-review-summary'] });
      void qc.invalidateQueries({ queryKey: ['admin-review-machine'] });
      void qc.invalidateQueries({ queryKey: ['admin-counts'] });
      void qc.invalidateQueries({ queryKey: ['triage-queue'] });
      void qc.invalidateQueries({ queryKey: ['admin-feedback-board'] });
      void qc.invalidateQueries({ queryKey: ['cruise-submission'] });
      void qc.invalidateQueries({ queryKey: ['cruise-list'] });
    },
  });
}

export type ReviewLookupType =
  'organizations' | 'cities' | 'countries' | 'unified_tags' | 'tag_categories';
export function useReviewLookup(table: ReviewLookupType, search: string, enabled: boolean) {
  return useQuery({
    queryKey: ['review-lookup', table, search],
    enabled: enabled && search.trim().length >= 2,
    queryFn: async (): Promise<Array<{ id: string; name: string }>> => {
      const { data, error } = await untypedFrom(table)
        .select('id,name')
        .ilike('name', `%${search.trim().replace(/[%_]/g, '')}%`)
        .order('name')
        .limit(20);
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<{ id: string; name: string }>;
    },
    staleTime: 60_000,
  });
}

type ReviewSummary = Pick<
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

async function fetchReviewSummary({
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
export function useAdminReviewSummary(enabled = true) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const result = useQuery<ReviewSummary>({
    queryKey: ['admin-review-summary', user?.id],
    enabled: enabled && !!user?.id,
    queryFn: fetchReviewSummary,
    retry: (failureCount, error) =>
      failureCount < 1 &&
      (error as Error & { code?: string }).code !== '57014' &&
      !isNonRetryableError(error),
    staleTime: (query) => (query.state.data?.source_health === undefined ? 0 : 30_000),
    refetchInterval: 5 * 60_000,
  });
  useEffect(() => {
    if (!enabled) {
      const queryKey = ['admin-review-summary', user?.id];
      if (!qc.getQueryCache().find({ queryKey, exact: true })?.isActive())
        void qc.cancelQueries({ queryKey, exact: true });
    }
  }, [enabled, user?.id, qc]);
  return result;
}

export function useSelectedReviewItem(
  selected: string | null,
  queue: string | null,
  enabled: boolean,
  knownItem?: ReviewItem,
) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const split = selected?.indexOf(':') ?? -1;
  const source = split > 0 ? selected!.slice(0, split) : queue;
  const id = split > 0 ? selected!.slice(split + 1) : selected;
  const valid = !!id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  const query = useQuery({
    queryKey: ['admin-review-item', user?.id, source, id],
    enabled: enabled && !!user?.id && !!source && valid,
    queryFn: async (): Promise<ReviewItem | null> => {
      const withGroup = async (item: ReviewItem | null): Promise<ReviewItem | null> => {
        if (!item || !isGroupedProposalSource(item)) return item;
        const { data, error } = await untypedRpc<ReviewProposalGroup>(
          'get_admin_review_group_for_item',
          { p_queue_type: item.queue_type, p_item_id: item.id },
        );
        if (error && (!('code' in error) || error.code !== 'PGRST202'))
          throw new Error(error.message);
        if (data?.fingerprint && data.members)
          qc.setQueryData(['review-proposal-group', user?.id, data.item.id], data);
        return data?.item ?? item;
      };
      if (knownItem?.id === id && knownItem.queue_type === source) return withGroup(knownItem);
      if (source === 'review-group') {
        const { data, error } = await untypedRpc<ReviewProposalGroup>(
          'get_admin_review_group_details',
          { p_group_id: id },
        );
        if (error) throw new Error(error.message);
        if (data?.fingerprint && data.members)
          qc.setQueryData(['review-proposal-group', user?.id, data.item.id], data);
        return data?.item ?? null;
      }
      if (source === 'review-case') {
        const { data, error } = await untypedRpc<{ item: ReviewItem }>(
          'get_admin_review_case_details',
          { p_case_id: id },
        );
        if (error) throw new Error(error.message);
        return withGroup(data?.item ?? null);
      }
      const { data, error } = await untypedRpc<ReviewItem>('get_admin_review_item', {
        p_queue_type: source,
        p_item_id: id,
      });
      if (error) throw new Error(error.message);
      return withGroup(data);
    },
    staleTime: 30_000,
  });
  return {
    ...query,
    members:
      query.data?.queue_type === 'review-group'
        ? qc.getQueryData<ReviewProposalGroup>(['review-proposal-group', user?.id, query.data.id])
            ?.members
        : undefined,
  };
}

/** Queue counts and machine activity share one authorized summary request. */
export function useReviewMachineActivity(enabled = true) {
  const query = useAdminReviewSummary(enabled);
  const summary = query.data;
  return {
    ...query,
    data: summary
      ? {
          decided24h: summary.machine_decided_24h,
          recent: [...(summary.machine_recent ?? [])].sort((a, b) => b.at.localeCompare(a.at)),
          researchEnabled: summary.research_enabled,
          researchTotal: summary.research_total,
          blockedTotal: summary.blocked_total,
          readyTotal: summary.ready_total,
          sourceHealth: summary.source_health,
        }
      : undefined,
  };
}

export interface RegionRecord {
  case_id: string;
  city_id: string;
  name: string;
  country_code: string | null;
  kind: 'region' | 'non_city';
  venues: number;
  events: number;
  people: number;
}
/**
 * Geography cases blocked on relinking: a state or county used as a city, or a record that is not
 * a city but still has venues, events or birthplaces. Read-only; they leave the queue once their
 * links are moved.
 */
export function useReviewRegionRecords() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['admin-review-region-records', user?.id],
    enabled: !!user?.id,
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedSupabase
        .rpc('get_admin_review_region_records')
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      return (data ?? []) as RegionRecord[];
    },
    staleTime: 5 * 60_000,
  });
}

export interface CohortResult {
  done: number;
  skipped: number;
  failed: number;
  firstError?: string;
}
/**
 * "Apply to N like this": one decision over a cohort of similar rows. Staging keeps its batch RPC;
 * every other source goes row by row through decideReview, i.e. the same RPC and the same server
 * gates as a single click. A row the server refuses is counted, never retried silently. The caller
 * is responsible for excluding outing/safety rows (see isBulkSafe in the review page).
 */
export function useReviewCohortBulk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: {
      items: ReviewItem[];
      /** 'suggested' = each row's own research_recommendation (action + payload). */
      action: 'approve' | 'reject' | 'suggested';
      notes: string;
    }): Promise<CohortResult> => {
      const result: CohortResult = { done: 0, skipped: 0, failed: 0 };
      const staging =
        args.action === 'suggested'
          ? []
          : args.items.filter((item) => item.queue_type === 'staging');
      if (staging.length && args.action !== 'suggested') {
        const { data, error } = await untypedRpc<{
          ok: boolean;
          count: number;
        }>('admin_review_bulk', {
          p_queue_type: 'staging',
          p_item_ids: staging.map((item) => item.id),
          p_action: args.action,
          p_notes: args.notes || null,
        });
        if (error || !data?.ok) {
          result.failed += staging.length;
          result.firstError = error?.message ?? 'The bulk decision was not saved.';
        } else {
          result.done += data.count;
          result.skipped += staging.length - data.count;
          await untypedRpc('reconcile_admin_review_cases', {
            p_queue_type: 'staging',
            p_item_ids: staging.map((item) => item.id),
          }).catch(() => undefined);
        }
      }
      for (const item of args.items) {
        if (args.action !== 'suggested' && item.queue_type === 'staging') continue;
        const suggestion = item.research_recommendation;
        if (args.action === 'suggested' && !suggestion) {
          result.skipped += 1;
          continue;
        }
        try {
          await decideReview(
            args.action === 'suggested' && suggestion
              ? {
                  item,
                  action: suggestion.recommendation,
                  notes: args.notes || suggestion.reason,
                  payload: suggestion.payload,
                }
              : {
                  item,
                  action: args.action as 'approve' | 'reject',
                  notes: args.notes,
                },
          );
          result.done += 1;
        } catch (err) {
          result.failed += 1;
          result.firstError ??= err instanceof Error ? err.message : String(err);
        }
      }
      return result;
    },
    onSettled: () => {
      for (const key of [
        'admin-review',
        'admin-review-item',
        'review-context',
        'review-case-details',
        'admin-review-summary',
        'admin-review-machine',
        'admin-counts',
      ])
        void qc.invalidateQueries({ queryKey: [key] });
    },
  });
}
