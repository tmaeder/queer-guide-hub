import { describe, expect, it } from 'vitest';
import { hasProgrammeTimeSummary } from '../programmeTimeSummary';

const fcknye = {
  id: 'parent',
  start_date: '2026-12-30T16:00:00Z',
  end_date: '2027-01-02T04:00:00Z',
  date_status: 'confirmed',
};
const nights = [
  {
    start_date: '2026-12-31T16:00:00Z',
    end_date: '2027-01-01T05:00:00Z',
    date_precision: 'datetime',
    programme_official: true,
    status: 'active',
  },
  {
    start_date: '2027-01-01T15:30:00Z',
    end_date: '2027-01-02T04:00:00Z',
    date_precision: 'datetime',
    programme_official: true,
    status: 'active',
  },
];

describe('umbrella time facts', () => {
  it('points the confirmed FCKNYE parent at its programme rather than claiming All Day', () => {
    expect(hasProgrammeTimeSummary(fcknye, fcknye.id, nights)).toBe(true);
  });
  it('does not treat a child as the programme umbrella', () => {
    expect(
      hasProgrammeTimeSummary({ ...fcknye, parent_event_id: 'other' }, fcknye.id, nights),
    ).toBe(false);
    expect(hasProgrammeTimeSummary(fcknye, 'other', nights)).toBe(false);
  });
  it('requires two official active timed entries with disjoint windows in the envelope', () => {
    expect(hasProgrammeTimeSummary(fcknye, fcknye.id, nights.slice(0, 1))).toBe(false);
    for (const patch of [
      { date_precision: 'day' },
      { programme_official: false },
      { status: 'unconfirmed' },
      { end_date: null },
      { start_date: '2027-01-01T04:00:00Z' },
      { end_date: '2027-01-03T04:00:00Z' },
    ]) {
      expect(
        hasProgrammeTimeSummary(fcknye, fcknye.id, [nights[0], { ...nights[1], ...patch }]),
      ).toBe(false);
    }
  });
  it('keeps projected, date-only and single-day envelopes unchanged', () => {
    expect(
      hasProgrammeTimeSummary({ ...fcknye, date_status: 'projected' }, fcknye.id, nights),
    ).toBe(false);
    expect(
      hasProgrammeTimeSummary(
        { ...fcknye, field_provenance: { start_date: { precision: 'day' } } },
        fcknye.id,
        nights,
      ),
    ).toBe(false);
    expect(
      hasProgrammeTimeSummary({ ...fcknye, end_date: '2026-12-30T23:00:00Z' }, fcknye.id, nights),
    ).toBe(false);
  });
});
