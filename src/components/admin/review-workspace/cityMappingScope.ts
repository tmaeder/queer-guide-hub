import type { ReviewItem } from '@/hooks/useAdminReview';

export interface CityMappingScope {
  assessment: 'current' | 'changed' | 'unavailable';
  original_count?: number;
  still_linked_count?: number;
  changed_link_count?: number;
  unavailable_count?: number;
  current_mapping_count?: number;
  evidence_current: boolean;
}

export function publicEventMappingDetails(item: ReviewItem) {
  const details = item.meta?.details;
  if (
    item.queue_type !== 'general-review' ||
    item.meta?.review_type !== 'city_link_conflict' ||
    !details ||
    typeof details !== 'object' ||
    Array.isArray(details)
  )
    return null;
  const d = details as Record<string, unknown>;
  if (
    d.restricted !== false ||
    d.member_type !== 'event' ||
    !['non settlement', 'region conflict'].includes(String(d.reason)) ||
    !(d.member_count != null || d.member_ids != null)
  )
    return null;
  return d;
}

/** Both accept and dismiss are terminal decisions over the original group.
 * The server independently verifies member versions while holding row locks. */
export function cityMappingBlockReason(
  item: ReviewItem,
  scope: CityMappingScope | null | undefined,
  fetching: boolean,
) {
  if (!publicEventMappingDetails(item)) return null;
  if (fetching) return 'Checking the original mapping members…';
  if (!scope || scope.assessment === 'unavailable')
    return 'Current mapping evidence is unavailable. Refresh before deciding.';
  if (scope.assessment !== 'current' || scope.evidence_current !== true)
    return 'Mapping membership or evidence changed. Wait for the mapping scan and refresh before deciding.';
  return null;
}
