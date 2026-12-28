import type { ReviewItem } from '@/hooks/useAdminReview';

export type Precision = '' | 'day' | 'month' | 'year';

export function isVenueClosureOnlyReview(item: ReviewItem): boolean {
  const d = item.meta.details as Record<string, unknown> | undefined;
  return (
    !!d &&
    !Array.isArray(d) &&
    item.queue_type === 'general-review' &&
    item.content_type === 'venue' &&
    item.entity_table === 'venues' &&
    item.meta.review_type === 'city_link_conflict' &&
    d.restricted === false &&
    d.hard_blocker === true &&
    !('member_ids' in d || 'member_count' in d || 'mapping_source' in d)
  );
}

export function closureDateValue(precision: Precision, input: string): string | null {
  if (!precision) return null;
  if (precision === 'year') return /^\d{4}$/.test(input) ? `${input}-01-01` : null;
  if (precision === 'month') return /^\d{4}-(0[1-9]|1[0-2])$/.test(input) ? `${input}-01` : null;
  return /^\d{4}-\d{2}-\d{2}$/.test(input) ? input : null;
}
