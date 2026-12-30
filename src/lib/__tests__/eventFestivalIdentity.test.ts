import { describe, expect, it } from 'vitest';
import { buildEventDedupArgs } from '../../../supabase/functions/_shared/event-dedup-args';
import { decideCandidate, DEDUP_REGISTRY } from '../../../supabase/functions/_shared/dedup-engine';

describe('event and festival ingest identity', () => {
  it('keeps nested date ranges and location evidence, skipping empty placeholders', () => {
    const args = buildEventDedupArgs({
      title: '',
      name: 'Northern Lights Festival',
      start_date: '',
      end_date: '',
      dates: { start: '2027-06-01T00:00:00Z', end: '2027-06-08T00:00:00Z' },
      location: { city: 'Oslo', country: 'NO', lat: 0, lng: 0 },
      city_id: 'city-1',
    });
    expect(args).toMatchObject({
      p_title: 'Northern Lights Festival',
      p_start_date: '2027-06-01T00:00:00Z',
      p_end_date: '2027-06-08T00:00:00Z',
      p_city: 'Oslo',
      p_country: 'NO',
      p_city_id: 'city-1',
      p_lat: 0,
      p_lng: 0,
    });
    expect(buildEventDedupArgs({ title: 'Undated' })).toBeNull();
  });

  it('uses the range-aware SQL blocker for incoming events', () => {
    expect(DEDUP_REGISTRY.event.candidateRpc).toBe('find_event_identity_candidates');
  });

  it('allows a proven festival range beyond 48h and across festival venues', () => {
    const v = decideCandidate(
      DEDUP_REGISTRY.event,
      [
        {
          entity_id: 'festival',
          match_type: 'festival_identity_range',
          score: 0.96,
          time_diff_hours: 96,
          distance_m: 5000,
        },
      ],
      {},
    );
    expect(v.decision).toBe('duplicate');
  });

  it('retains ordinary event occurrence and location vetoes', () => {
    for (const evidence of [{ time_diff_hours: 72 }, { distance_m: 5000 }]) {
      const v = decideCandidate(
        DEDUP_REGISTRY.event,
        [{ entity_id: 'show', match_type: 'despaced_exact', score: 0.99, ...evidence }],
        {},
      );
      expect(v.decision).toBe('unique');
    }
  });

  it('keeps ambiguous festival overlaps in review even with semantic confirmation', () => {
    const v = decideCandidate(
      DEDUP_REGISTRY.event,
      [
        {
          entity_id: 'festival',
          match_type: 'festival_identity_review',
          score: 0.88,
          time_diff_hours: 96,
        },
        { entity_id: 'festival', match_type: 'semantic', score: 1 },
      ],
      {},
    );
    expect(v.decision).toBe('merge_candidate');
    expect(v.score).toBeLessThan(DEDUP_REGISTRY.event.thresholds.autoMerge);
  });
});
