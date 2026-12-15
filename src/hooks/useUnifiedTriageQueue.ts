/**
 * Shared triage item shape. The `get_unified_triage_queue` hook that used to live here had no
 * caller left after /admin moved to `get_admin_review_worklist`, so only the types remain.
 */
export interface TriageItem {
  id: string;
  queue_type: string;
  content_type: string;
  title: string;
  subtitle: string;
  status: string;
  confidence_score: number | null;
  created_at: string;
  source: string;
  entity_id: string | null;
  entity_table: string | null;
  has_diff: boolean;
  reporter_id: string | null;
  meta: Record<string, unknown>;
  /** Per-item safety gating from the queue view, e.g. {requires_confirm, risk_tier}. */
  risk_flags?: Record<string, unknown>;
}

/**
 * Routine approval requires confidence strictly above this bar.
 * Mirrors native worker/cron defaults in 99991797326129; field, source and
 * protected-identity checks remain part of each native decision path.
 */
export const AUTO_DECISION_MIN_CONFIDENCE = 0.7;

export type TriageActionType = 'approve' | 'reject' | 'skip' | 'reopen';
