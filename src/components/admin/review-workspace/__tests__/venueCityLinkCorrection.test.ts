import { expect, it } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { isVenueLocationOnlyReview, isVenueCityLinkCorrectionReview } from '../venueLocationOnly';
const base = {
  queue_type: 'general-review',
  content_type: 'venue',
  entity_table: 'venues',
  meta: {
    review_type: 'city_link_conflict',
    details: {
      reason: 'region conflict',
      expected_region: 'US-CT',
      restricted: false,
      hard_blocker: true,
    },
  },
};
const run = (overrides: Record<string, unknown> = {}) =>
  isVenueCityLinkCorrectionReview({
    ...base,
    meta: { ...base.meta, details: { ...base.meta.details, ...overrides } },
  } as unknown as ReviewItem);
it('expands only location-only review UI, never the hotel coordinate predicate', () => {
  expect(run()).toBe(true);
  expect(isVenueLocationOnlyReview(base as unknown as ReviewItem)).toBe(false);
  expect(run({ reason: 'distant city' })).toBe(true);
  for (const d of [
    { expected_region: null },
    { expected_region: 'oops' },
    { restricted: true },
    { hard_blocker: false },
    { member_ids: ['x'] },
    { member_count: 2 },
    { mapping_source: 'group' },
    { reason: 'source region conflict' },
    { reason: 'non settlement' },
  ])
    expect(run(d)).toBe(false);
  expect(
    isVenueCityLinkCorrectionReview({ ...base, entity_table: 'events' } as unknown as ReviewItem),
  ).toBe(false);
});
