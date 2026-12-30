import type { ReviewItem } from '@/hooks/useAdminReview';

export function isVenueLocationOnlyReview(item: ReviewItem): boolean {
  const details = item.meta.details;
  if (!details || typeof details !== 'object' || Array.isArray(details)) return false;
  const d = details as Record<string, unknown>;
  return (
    item.queue_type === 'general-review' &&
    item.content_type === 'venue' &&
    item.entity_table === 'venues' &&
    item.meta.review_type === 'city_link_conflict' &&
    d.reason === 'distant city' &&
    d.restricted === false &&
    d.hard_blocker === true &&
    !('member_ids' in d || 'member_count' in d || 'mapping_source' in d)
  );
}

export function isVenueCityLinkCorrectionReview(item: ReviewItem): boolean {
  if (isVenueLocationOnlyReview(item)) return true;
  const details = item.meta.details;
  if (!details || typeof details !== 'object' || Array.isArray(details)) return false;
  const d = details as Record<string, unknown>;
  // This is only a UI eligibility prefilter. The server binds actual current
  // distance, region, city candidate, privacy flags and source fingerprint.
  return (
    item.queue_type === 'general-review' &&
    item.content_type === 'venue' &&
    item.entity_table === 'venues' &&
    item.meta.review_type === 'city_link_conflict' &&
    d.reason === 'region conflict' &&
    typeof d.expected_region === 'string' &&
    /^[A-Z]{2}-[A-Z0-9]{1,4}$/.test(d.expected_region) &&
    d.restricted === false &&
    d.hard_blocker === true &&
    !('member_ids' in d || 'member_count' in d || 'mapping_source' in d)
  );
}

// This is only a UI prefilter for three independently verified cases. The
// server binds the exact current record, receipt, canonical city and fingerprint.
const PILOT_REVIEW_IDS = new Set([
  'f4c27d17-5b35-4bc3-88a2-24ce9e9bef29',
  'e1781780-97d9-4c9a-97a3-cc9ad1513987',
  '79f53871-8aac-4232-abd1-efb6b6e0d12d',
]);

export function isCabaRegionReview(item: ReviewItem): boolean {
  const details = item.meta.details as Record<string, unknown> | undefined;
  return (
    isVenueCityLinkCorrectionReview(item) &&
    PILOT_REVIEW_IDS.has(item.id) &&
    details?.reason === 'region conflict' &&
    details.expected_region === 'AR-B'
  );
}

interface Candidate {
  id: string;
  name: string;
  region_name: string;
  region_code: string;
  distance_m: number;
}
export interface LocationContext {
  venue_id: string;
  name: string;
  city: string;
  state: string;
  country: string;
  postal_code: string | null;
  address: string | null;
  updated_at: string;
  evidence?: string;
  address_editable: boolean;
  candidates: Candidate[];
}
export interface LocationDraft {
  cityId: string;
  postal: string;
  address: string;
  source: string;
  note: string;
  confirmed: boolean;
}

export function venueLocationOnlyPayload(
  reviewId: string,
  context: LocationContext,
  draft: LocationDraft,
) {
  return {
    p_review_id: reviewId,
    p_expected_evidence: context.evidence,
    p_expected_updated_at: context.updated_at,
    p_city_id: draft.cityId,
    p_postal_code: draft.postal.trim(),
    p_address: draft.address.trim(),
    p_source_url: draft.source.trim(),
    p_source_note: draft.note.trim(),
    p_confirmed: draft.confirmed,
  };
}

export function venueAddressOnlyPayload(context: LocationContext, draft: LocationDraft) {
  return {
    p_venue_id: context.venue_id,
    p_expected_updated_at: context.updated_at,
    p_postal_code: draft.postal.trim(),
    p_address: draft.address.trim(),
    p_source_url: draft.source.trim(),
    p_source_note: draft.note.trim(),
    p_confirmed: draft.confirmed,
  };
}
