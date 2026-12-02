import { describe, expect, it } from 'vitest';
import { formatExpectedMonth, isDateProjected } from '@/lib/event-time';

describe('projected event dates', () => {
  it('only date_status projected counts', () => {
    expect(isDateProjected({ date_status: 'projected' })).toBe(true);
    expect(isDateProjected({ date_status: 'confirmed' })).toBe(false);
    expect(isDateProjected({})).toBe(false);
    expect(isDateProjected(null)).toBe(false);
  });

  it('shows the month and year only, in UTC', () => {
    expect(formatExpectedMonth('2027-06-01T00:00:00+00:00')).toBe('June 2027');
    expect(formatExpectedMonth('2027-08-31T23:30:00+00:00', 'de')).toBe('August 2027');
  });
});
