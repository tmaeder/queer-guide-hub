import type { ReviewItem } from '@/hooks/useAdminReview';
import type { NoVenueReason, ReviewOutcome } from '@/hooks/useReviewOutcome';

export const NO_VENUE_REASONS: { value: NoVenueReason; label: string }[] = [
  { value: 'changes', label: 'The location changes from date to date' },
  { value: 'several', label: 'It takes place in several venues' },
  { value: 'not_announced', label: 'The venue is not announced yet' },
];

export interface OutcomeOption {
  outcome: Exclude<ReviewOutcome, 'no_fixed_venue'>;
  label: string;
  /** What is stored, what readers see, and when the question comes back. */
  consequence: string;
  save: string;
  /** The current record version is part of the decision. */
  needsRecord: boolean;
}

/** The extra decision for this item, when neither approving nor rejecting it would be true. */
export function reviewOutcomeOption(item: ReviewItem): OutcomeOption | null {
  const meta = item.meta ?? {};
  if (item.queue_type === 'event-quality' && meta.issue_code === 'LIVENESS_STALE' && item.entity_id)
    return {
      outcome: 'date_unconfirmed',
      label: 'The organiser has not confirmed the date',
      consequence:
        'Readers see “Expected” and the month instead of a date. Nothing is recorded as checked. The question comes back when the date changes, or 30 days before the event.',
      save: 'Save as unconfirmed date',
      needsRecord: true,
    };
  if (item.queue_type === 'geography' && item.entity_table === 'cities' && item.entity_id)
    return {
      outcome: 'not_a_city',
      label: 'This is not a city',
      consequence:
        'For a region, forest or other area. The record stays as a hidden reference, out of search engines. Linked venues and events stay where they are. The question comes back when its name, position or country changes.',
      save: 'Keep as hidden reference',
      needsRecord: true,
    };
  const photo = meta.proposed_value as { source?: unknown } | null | undefined;
  if (
    ['quality-venue', 'quality-other'].includes(item.queue_type) &&
    (meta.field ?? item.subtitle) === 'cover_photo' &&
    photo?.source === 'venue_website'
  )
    return {
      outcome: 'image_rights_missing',
      label: 'We have no permission for this photo',
      consequence:
        'The photo is not published and its stored copy is blocked. No more photos are proposed from this website until its address changes.',
      save: 'Save as rights missing',
      needsRecord: false,
    };
  return null;
}
