import { untypedRpc } from '@/integrations/supabase/untyped';
import { DECISION_TIMEOUT_MS, withTimeout } from '@/hooks/useReviewStatus';

export type ReviewOutcome =
  'no_fixed_venue' | 'date_unconfirmed' | 'not_a_city' | 'image_rights_missing';
export type NoVenueReason = 'changes' | 'several' | 'not_announced';
export interface OutcomeTarget {
  id: string;
  updated_at?: string;
}
export interface OutcomeDecision {
  outcome: ReviewOutcome;
  targets: OutcomeTarget[];
  kind?: NoVenueReason;
}
export interface OutcomeResult {
  batchId: string;
  saved: number;
  failed: { id: string; error: string }[];
  /** A later request failed; what was saved before it stays saved and can be undone. */
  interrupted?: string;
}

/**
 * Saves a decision that is neither "approve" nor "reject". Many records go in short requests that
 * share one batch id; repeating a request for the same batch changes nothing.
 */
export async function saveReviewOutcome(
  decision: OutcomeDecision,
  onProgress?: (handled: number) => void,
): Promise<OutcomeResult> {
  const batchId = crypto.randomUUID();
  const saved = new Set<string>();
  const failed: OutcomeResult['failed'] = [];
  let open = decision.targets.map(({ id, updated_at }) => ({ id, updated_at }));
  while (open.length) {
    const { data, error } = await withTimeout(
      untypedRpc<{
        ok?: boolean;
        saved: string[];
        failed: OutcomeResult['failed'];
        remaining: OutcomeTarget[];
      }>('decide_admin_review_outcome', {
        p_batch_id: batchId,
        p_outcome: decision.outcome,
        p_targets: open,
        p_kind: decision.kind ?? null,
      }),
      DECISION_TIMEOUT_MS,
      'The server did not answer.',
    ).catch((error: Error) => ({
      data: null,
      error,
    }));
    const stuck = !error && data?.ok && data.remaining.length >= open.length;
    if (error || !data?.ok || stuck) {
      const message = error?.message ?? 'The decision was not confirmed.';
      if (!saved.size) throw new Error(message);
      return { batchId, saved: saved.size, failed, interrupted: message };
    }
    data.saved.forEach((id) => saved.add(id));
    failed.push(...data.failed);
    open = data.remaining as typeof open;
    onProgress?.(saved.size + failed.length);
  }
  return { batchId, saved: saved.size, failed };
}

export async function undoReviewOutcome(batchId: string) {
  let undone = 0;
  const skipped: { id: string; error: string }[] = [];
  for (;;) {
    const { data, error } = await untypedRpc<{
      ok?: boolean;
      undone: number;
      skipped: { id: string; error: string }[];
      remaining: number;
    }>('undo_admin_review_outcome', { p_batch_id: batchId });
    if (error || !data?.ok) throw new Error(error?.message ?? 'Undo was not confirmed.');
    undone += data.undone;
    skipped.push(...data.skipped);
    if (!data.remaining || !data.undone) return { undone, skipped };
  }
}
