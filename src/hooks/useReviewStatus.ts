import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { untypedRpc } from '@/integrations/supabase/untyped';

/** The parts of a review item that identify its case and its source row. */
export interface ReviewRef {
  id: string;
  queue_type: string;
  meta?: Record<string, unknown> | null;
}
export interface ReviewStatus {
  /** null: this source cannot be checked here, the save itself decides. */
  open: boolean | null;
  changed: boolean;
  decided_by: 'automation' | 'staff' | null;
}

export const DECISION_TIMEOUT_MS = 30_000;
const STATUS_TIMEOUT_MS = 10_000;
const POLL_MS = 20_000;

/** The case was decided, automatically or by someone else, since it was opened. */
export class ReviewClosedError extends Error {
  constructor(decidedBy: ReviewStatus['decided_by']) {
    super(reviewClosedMessage(decidedBy));
    this.name = 'ReviewClosedError';
  }
}
export const reviewClosedMessage = (decidedBy?: ReviewStatus['decided_by']) =>
  decidedBy === 'automation'
    ? 'This case was already decided automatically.'
    : 'This case is already decided.';

const caseOf = (item: ReviewRef) =>
  item.meta?.review_case as { id?: string; fingerprint?: string } | undefined;
export const reviewStatusKey = (item: ReviewRef) =>
  caseOf(item)?.id ? `case:${caseOf(item)!.id}` : `${item.queue_type}:${item.id}`;

/** No request may leave the page on "Saving…" without an end. */
export function withTimeout<T>(request: PromiseLike<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    Promise.resolve(request),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** Reads the source row, not the case list. Resolves to null when the check itself fails. */
export async function fetchReviewStatus(item: ReviewRef): Promise<ReviewStatus | null> {
  const reviewCase = caseOf(item);
  try {
    const { data, error } = await withTimeout(
      untypedRpc<ReviewStatus>('get_admin_review_status', {
        p_queue_type: item.queue_type,
        p_item_id: item.id,
        p_case_id: reviewCase?.id ?? null,
        p_fingerprint: reviewCase?.fingerprint ?? null,
      }),
      STATUS_TIMEOUT_MS,
      'Status check timed out',
    );
    if (error || !data) return null;
    if (data.open === false) {
      // Take the closed case off the list now instead of at the next scheduled sync.
      const queue = item.meta?.original_queue_type ?? item.queue_type;
      const id = item.meta?.original_item_id ?? item.id;
      if (queue !== 'review-case' && queue !== 'review-group')
        await withTimeout(
          untypedRpc('reconcile_admin_review_cases', { p_queue_type: queue, p_item_ids: [id] }),
          STATUS_TIMEOUT_MS,
          'Sync timed out',
        ).catch(() => undefined);
    }
    return data;
  } catch {
    return null;
  }
}

/** Throws when the case is closed or its evidence changed since the reviewer opened it. */
export function assertStatusOpen(status: ReviewStatus | null) {
  if (status?.open === false) throw new ReviewClosedError(status.decided_by);
  if (status?.changed)
    throw new Error(
      'This case changed since you opened it. Check the current version, then decide.',
    );
}

/** Check for inline editors: call before saving. The open page shows the result as well. */
export function useAssertReviewOpen() {
  const client = useQueryClient();
  const { user } = useAuth();
  return useCallback(
    async (item: ReviewRef) => {
      const status = await fetchReviewStatus(item);
      if (status)
        client.setQueryData(['admin-review-status', user?.id, reviewStatusKey(item)], status);
      if (status?.changed) void client.invalidateQueries({ queryKey: ['review-case-details'] });
      assertStatusOpen(status);
    },
    [client, user?.id],
  );
}

/** Watches the case on screen so that a parallel decision shows without a save. */
export function useReviewStatus(item: ReviewRef | null | undefined, enabled: boolean) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['admin-review-status', user?.id, item ? reviewStatusKey(item) : null],
    // Opening a case has just read it; the first check comes after one interval.
    enabled: enabled && !!user?.id && !!item,
    queryFn: () => fetchReviewStatus(item!),
    initialData: null,
    staleTime: POLL_MS,
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: 'always',
    retry: false,
  });
}
