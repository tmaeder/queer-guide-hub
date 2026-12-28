import type { ReviewItem } from '@/hooks/useAdminReview';

export function isPublicCityLinkRetry(item: ReviewItem): boolean {
  const details = item.meta.details;
  if (!details || typeof details !== 'object' || Array.isArray(details)) return false;
  const d = details as Record<string, unknown>;
  return (
    item.queue_type === 'general-review' &&
    item.content_type === 'venue' &&
    item.entity_table === 'venues' &&
    item.meta.review_type === 'city_link_conflict' &&
    ['distant city', 'region conflict', 'non settlement'].includes(String(d.reason)) &&
    d.restricted === false &&
    d.hard_blocker === true &&
    typeof d.evidence === 'string' &&
    /^[a-f0-9]{32}$/.test(d.evidence) &&
    !('member_ids' in d || 'member_count' in d || 'mapping_source' in d)
  );
}
