import { describe, expect, it } from 'vitest';
import { effectiveParentId, suggestProgrammeParent } from '../programmeSuggestion';
import { resolveDecision } from '../resolveDecision';
import { isBulkSafe } from '@/components/admin/review-workspace/reviewContracts';
import type { TriageItem } from '@/hooks/useUnifiedTriageQueue';
import type { ReviewItem } from '@/hooks/useAdminReview';

// The live Folsom Europe pair (dedup_review_queue 6ec3882d…, 2026-12-13).
const festival = {
  id: 'festival',
  title: 'Folsom Europe',
  start_date: '2025-08-25T00:00:00+00:00',
  end_date: '2025-08-31T23:59:00+00:00',
  part_of: null,
};
const party = {
  id: 'party',
  title: 'Adam Offizielle Eröffnungsparty von Europe Folsom',
  start_date: '2025-08-28T00:00:00+00:00',
  end_date: '2025-08-28T23:59:00+00:00',
  part_of: null,
};
const pair = (keep: object, drop: object, content_type = 'event') =>
  ({
    id: 'q',
    queue_type: 'dedup-review',
    content_type,
    meta: { keep_id: (keep as { id: string }).id, keep, drop },
  }) as unknown as TriageItem;

describe('suggestProgrammeParent', () => {
  it('festival + one night inside it: the festival is the parent, either order', () => {
    expect(suggestProgrammeParent({ keep: festival, drop: party })).toEqual({
      parentId: 'festival',
      childId: 'party',
    });
    expect(suggestProgrammeParent({ keep: party, drop: festival })?.parentId).toBe('festival');
  });

  it('two rows of the same festival are not a programme', () => {
    const copy = { ...festival, id: 'copy', start_date: '2025-08-27T00:00:00+00:00' };
    expect(suggestProgrammeParent({ keep: festival, drop: copy })).toBeNull();
  });

  it('a night outside the festival window is not suggested', () => {
    const later = { ...party, start_date: '2025-09-10T00:00:00+00:00', end_date: null };
    expect(suggestProgrammeParent({ keep: festival, drop: later })).toBeNull();
  });

  it('never suggests a chain: a side that is already a child cannot take part', () => {
    expect(suggestProgrammeParent({ keep: festival, drop: { ...party, part_of: 'X' } })).toBeNull();
    expect(suggestProgrammeParent({ keep: { ...festival, part_of: 'X' }, drop: party })).toBeNull();
  });
});

describe('decision', () => {
  it('approve links by default, and merges once the reviewer picks "same event"', () => {
    const item = pair(festival, party);
    const link = resolveDecision(item, 'approve', {});
    expect(link.ok && link.payload).toEqual({ parent_id: 'festival' });
    const merge = resolveDecision(item, 'approve', { parentId: null });
    expect(merge.ok && merge.payload).toBeUndefined();
  });

  it('only event pairs get the default', () => {
    expect(effectiveParentId(pair(festival, party, 'venue'), undefined)).toBeNull();
  });

  it('bulk approve never takes a festival + part pair', () => {
    const base = { risk: 'normal', risk_flags: {}, human_reason: null } as Partial<ReviewItem>;
    expect(isBulkSafe({ ...pair(festival, party), ...base } as ReviewItem)).toBe(false);
  });
});
