import { describe, expect, it } from 'vitest';
import { formatEventDate } from '../eventDateDisplay';

describe('venue event date display', () => {
  it('shows explicit midnight instant on previous local calendar day', () => {
    const timed = formatEventDate('2027-02-14T00:00:00Z', null, 'America/Chicago', 'en-US', {
      start_date: { precision: 'minute' },
    });
    expect(timed).toContain('February 13');
    expect(timed).not.toContain('February 14');
  });
  it('uses separate calendar days for timed start and date-only end', () => {
    const mixed = formatEventDate(
      '2027-02-14T02:00:00Z',
      '2027-02-14T00:00:00Z',
      'America/Chicago',
      'en-US',
      { start_date: { precision: 'minute' }, end_date: { precision: 'day' } },
    );
    expect(mixed).toMatch(/Feb 13.*14.*2027/);
  });
  it('retains existing legacy date-only range', () => {
    const dates = formatEventDate(
      '2026-08-16T00:00:00Z',
      '2026-08-24T23:59:00Z',
      'America/Toronto',
    );
    expect(dates).toContain('Aug 16, 2026');
    expect(dates).toContain('Aug 24, 2026');
  });
});
