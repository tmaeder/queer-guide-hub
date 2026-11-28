import { describe, expect, it } from 'vitest';
import { getEventLiveState } from '@/lib/event-countdown';
import { festivalTiming } from '@/lib/festivals';
import { calendarDaysUntil } from '@/lib/eventTiming';

/**
 * The event page ("Starts in N days") and the festival page ("In N days")
 * counted the same edition differently: the event page rounded the ms gap,
 * the festival page counted calendar days. Both now read calendarDaysUntil.
 */
const daysOnEventPage = (start: string, now: number, tz?: string | null) => {
  const s = getEventLiveState(start, null, now, tz);
  const m = s.label.match(/Starts in (\d+) days?/);
  return m ? Number(m[1]) : null;
};
const daysOnFestivalPage = (start: string, now: number, tz?: string | null) => {
  const timing = festivalTiming({ start_date: start, end_date: null, timezone: tz }, new Date(now));
  return timing.kind === 'soon' ? timing.inDays : null;
};

describe('event and festival countdowns agree', () => {
  const cases: Array<[string, string, string | null]> = [
    // Date-only edition, reader mid-afternoon: the old ms rounding said 49, calendar 50.
    ['2027-01-17T00:00:00Z', '2026-11-28T15:00:00Z', 'Australia/Melbourne'],
    ['2027-01-17T00:00:00Z', '2026-11-28T15:00:00Z', null],
    // Timed start in the evening, local time; and late at night in the event zone.
    ['2027-01-16T09:00:00Z', '2026-11-28T22:30:00Z', 'Australia/Melbourne'],
    ['2026-12-05T19:00:00Z', '2026-11-28T06:00:00Z', 'Europe/Berlin'],
    ['2026-12-05T19:00:00Z', '2026-11-28T23:30:00Z', 'America/New_York'],
  ];
  it.each(cases)('start %s at %s (%s)', (start, nowIso, tz) => {
    const now = Date.parse(nowIso);
    const expected = calendarDaysUntil(start, now, tz);
    expect(daysOnEventPage(start, now, tz)).toBe(expected);
    expect(daysOnFestivalPage(start, now, tz)).toBe(expected);
  });

  it('counts the stored date for a date-only listing', () => {
    expect(calendarDaysUntil('2027-01-17T00:00:00Z', Date.parse('2026-11-28T15:00:00Z'))).toBe(50);
  });

  it('counts in the event zone, not UTC', () => {
    // 2026-11-28 23:30 in New York is already the 29th in UTC.
    expect(
      calendarDaysUntil(
        '2026-12-05T19:00:00Z',
        Date.parse('2026-11-29T04:30:00Z'),
        'America/New_York',
      ),
    ).toBe(7);
  });
});
