import { describe, it, expect } from 'vitest';
import { isOpenNow, hoursDisplay, toRegularSlots, parseClockMinutes } from './openingHours';
import { parseClock } from '../../functions/_lib/venueHours';

// 2026-06-08 is a Monday (slot day 1), 2026-06-09 a Tuesday (slot day 2).
const monNoon = new Date('2026-06-08T12:00:00');
const monMorning = new Date('2026-06-08T09:00:00');
const tueEarly = new Date('2026-06-09T01:00:00');

describe('isOpenNow', () => {
  it('returns null without usable data', () => {
    expect(isOpenNow(null)).toBeNull();
    expect(isOpenNow({})).toBeNull();
    expect(isOpenNow({ regular: [] })).toBeNull();
    expect(isOpenNow('nonsense')).toBeNull();
  });

  it('is open inside a same-day slot', () => {
    const hours = { regular: [{ day: 1, open: '1000', close: '2200' }] };
    expect(isOpenNow(hours, monNoon)).toBe(true);
  });

  it('is closed before opening', () => {
    const hours = { regular: [{ day: 1, open: '1000', close: '2200' }] };
    expect(isOpenNow(hours, monMorning)).toBe(false);
  });

  it('handles an overnight slot that runs past midnight (+HHMM)', () => {
    // Monday 22:00 → 02:00, checked at Tuesday 01:00.
    const hours = { regular: [{ day: 1, open: '2200', close: '+0200' }] };
    expect(isOpenNow(hours, tueEarly)).toBe(true);
  });

  it('does not report open for an unrelated day', () => {
    const hours = { regular: [{ day: 3, open: '1000', close: '2200' }] };
    expect(isOpenNow(hours, monNoon)).toBe(false);
  });
});

describe('hoursDisplay', () => {
  it('returns the display string when present', () => {
    expect(hoursDisplay({ display: 'Open Daily 10:00-23:59' })).toBe('Open Daily 10:00-23:59');
  });
  it('returns null when absent', () => {
    expect(hoursDisplay({})).toBeNull();
    expect(hoursDisplay(null)).toBeNull();
  });
});

// Pennylane, Dublin: the row as stored, `weekly` shape (2026-12-19).
const PENNYLANE = {
  format: 'weekly_intervals',
  weekly: [
    { day: 'MO', start: '17:00', end: '23:30' },
    { day: 'TU', start: '17:00', end: '23:30' },
    { day: 'WE', start: '17:00', end: '23:30' },
    { day: 'TH', start: '17:00', end: '23:30' },
    { day: 'FR', start: '17:00', end: '00:30' },
    { day: 'SA', start: '16:00', end: '00:30' },
    { day: 'SU', start: '17:00', end: '23:00' },
  ],
  confidence: 'feed',
};

describe('toRegularSlots', () => {
  it('passes `regular` through unchanged', () => {
    const regular = [{ day: 1, open: '1000', close: '2200' }];
    expect(toRegularSlots({ regular })).toBe(regular);
  });

  it('converts `weekly`, marking a close after midnight with +', () => {
    const slots = toRegularSlots(PENNYLANE)!;
    expect(slots).toHaveLength(7);
    expect(slots).toContainEqual({ day: 1, open: '1700', close: '2330' });
    expect(slots).toContainEqual({ day: 6, open: '1600', close: '+0030' });
  });

  it('converts day-key strings in 12- and 24-hour forms', () => {
    expect(toRegularSlots({ mon: '3pm–2am', tue: 'Closed' })).toEqual([
      { day: 1, open: '1500', close: '+0200' },
    ]);
    expect(toRegularSlots({ fri: '11:30 AM - 10:00 PM' })).toEqual([
      { day: 5, open: '1130', close: '2200' },
    ]);
  });

  it('reads a row stored as a JSON string', () => {
    expect(toRegularSlots('{"sun":"10:00-18:00"}')).toEqual([
      { day: 7, open: '1000', close: '1800' },
    ]);
  });

  it('reads per-day arrays of {open, close}', () => {
    expect(toRegularSlots({ wed: [{ open: '09:00', close: '17:00' }] })).toEqual([
      { day: 3, open: '0900', close: '1700' },
    ]);
  });

  it('drops a day it cannot read instead of guessing', () => {
    expect(toRegularSlots({ mon: 'by appointment', tue: '5-9' })).toBeNull();
    expect(toRegularSlots({ display: 'Mon-Fri 9-5' })).toBeNull();
  });
});

describe('isOpenNow across shapes', () => {
  it('reads `weekly`: Saturday 13:25 closed, 20:00 open, Sunday 00:15 still open', () => {
    expect(isOpenNow(PENNYLANE, new Date('2026-12-19T13:25:00'))).toBe(false);
    expect(isOpenNow(PENNYLANE, new Date('2026-12-19T20:00:00'))).toBe(true);
    expect(isOpenNow(PENNYLANE, new Date('2026-12-20T00:15:00'))).toBe(true);
    expect(isOpenNow(PENNYLANE, new Date('2026-12-20T00:45:00'))).toBe(false);
  });

  it('reads day keys', () => {
    expect(isOpenNow({ mon: '3pm–2am' }, monNoon)).toBe(false);
    expect(isOpenNow({ mon: '3pm–2am' }, tueEarly)).toBe(true);
  });
});

describe('parseClockMinutes matches the crawler parser', () => {
  const samples = [
    '5pm',
    '10:30 AM',
    '17:00',
    '1700',
    '24:00',
    '+0000',
    '12am',
    '12 p.m.',
    '5',
    '13pm',
    '9:75',
    '',
    'noon',
  ];
  it.each(samples)('%s', (raw) => {
    const ours = parseClockMinutes(raw);
    const theirs = parseClock(raw);
    const asMinutes =
      theirs == null ? null : Number(theirs.slice(0, 2)) * 60 + Number(theirs.slice(3));
    expect(ours).toBe(asMinutes);
  });
});
