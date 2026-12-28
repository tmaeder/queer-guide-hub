import type { ReviewItem } from '@/hooks/useAdminReview';

export function isCityBoundaryReview(item: ReviewItem): boolean {
  const details = item.meta.details;
  if (!details || typeof details !== 'object' || Array.isArray(details)) return false;
  const d = details as Record<string, unknown>;
  return (
    item.queue_type === 'general-review' &&
    item.content_type === 'city' &&
    item.entity_table === 'cities' &&
    item.meta.review_type === 'city_link_conflict' &&
    (d.reason === 'city region boundary' || d.reason === 'city country boundary') &&
    d.restricted === false &&
    !('member_ids' in d || 'member_count' in d || 'mapping_source' in d)
  );
}
