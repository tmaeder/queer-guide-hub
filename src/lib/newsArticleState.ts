/**
 * One label for an article's state in admin lists. Record state (merged,
 * archived) wins; otherwise the label names its axis — the quality check —
 * instead of mixing a raw `quality_status` value ("passed") with an invented
 * word ("Unreviewed") as though they described the same thing.
 */
const QUALITY_LABELS: Record<string, string> = {
  pending: 'Pending',
  passed: 'Passed',
  review: 'Needs review',
  rejected: 'Rejected',
};

export function newsArticleStateLabel(row: {
  duplicate_of_id?: string | null;
  archived_at?: string | null;
  quality_status?: string | null;
}): string {
  if (row.duplicate_of_id) return 'Merged into another article';
  if (row.archived_at) return 'Archived';
  const q = row.quality_status;
  // NULL is the pre-pipeline corpus: never checked, not "unreviewed by a person".
  if (!q) return 'Quality check: Not run';
  return `Quality check: ${QUALITY_LABELS[q] ?? q}`;
}
