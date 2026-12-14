import { describe, expect, it } from 'vitest';
import { repairGuidance } from '../repairGuidance';
import type { ReviewItem } from '@/hooks/useAdminReview';

// Evidence shapes copied from live admin_review_cases rows (2026-12-13).
const item = (issue_code: string, evidence: Record<string, unknown>) =>
  ({
    queue_type: 'event-quality',
    meta: { workflow: 'event-quality', issue_code, evidence, severity: 'high' },
  }) as unknown as ReviewItem;

describe('repairGuidance', () => {
  it.each(['DESCRIPTION_MISSING', 'DESCRIPTION_THIN'])(
    'gives concrete source and editing checks for %s',
    (code) => {
      const guidance = repairGuidance(item(code, {}))!;
      expect(guidance.fields[0].field).toBe('description');
      expect(guidance.checks.join(' ')).toContain('at least 80 characters');
      expect(guidance.checks.join(' ')).toContain('event name, date and location');
      expect(guidance.checks.join(' ')).toContain('instead of inventing');
    },
  );
  it('LIVENESS_STALE: says it was never confirmed and points at the ticket page', () => {
    const g = repairGuidance(
      item('LIVENESS_STALE', { liveness_status: 'unknown', last_verified_at: null }),
    )!;
    expect(g.problem).toMatch(/never been confirmed/);
    expect(g.fields.map((f) => f.field)).toEqual(['ticket_url', 'website', 'start_date']);
  });

  it('DESCRIPTION_REUSED: names how many events share the text and flags the description', () => {
    const g = repairGuidance(item('DESCRIPTION_REUSED', { cluster_size: 24 }))!;
    expect(g.problem).toBe('The same description is used on 24 events.');
    expect(g.fields[0]).toMatchObject({
      field: 'description',
      reason: expect.stringMatching(/23 other events/),
    });
  });

  it('DEDUP_CANDIDATE: links to the pair that must be decided first', () => {
    const g = repairGuidance(item('DEDUP_CANDIDATE', { pairs: [{ review_id: 'abc' }] }))!;
    expect(g.link).toEqual({ label: 'Open the duplicate pair', selected: 'dedup-review:abc' });
  });

  it('description cleanup: one concrete check per reported issue', () => {
    const g = repairGuidance(
      item('description_cleanup_review', { issues: ['needs_english', 'edition_conflict'] }),
    )!;
    expect(g.checks).toHaveLength(2);
    expect(g.checks[0]).toMatch(/not in English/);
  });

  it('an unknown code still says something, and other queues get nothing', () => {
    expect(repairGuidance(item('IMAGE_MISSING', {}))!.problem).toBe('Image missing.');
    expect(repairGuidance({ queue_type: 'tags', meta: {} } as unknown as ReviewItem)).toBeNull();
  });
});
