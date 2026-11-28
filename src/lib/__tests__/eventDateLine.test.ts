import { describe, expect, it } from 'vitest';
import { eventDateLine, orderRelatedEvents } from '@/lib/eventDateLine';

const t = (_k: string, f: string) => f;
const NOW = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();

describe('eventDateLine', () => {
  it('gives a short date for an upcoming occurrence this year', () => {
    const line = eventDateLine(
      { id: 'a', start_date: '2031-12-06T20:00:00Z', timezone: 'Europe/Berlin' },
      'en-GB',
      t,
      Date.parse('2031-11-01T12:00:00Z'),
    );
    expect(line).toBe('Sat 6 Dec');
  });
  it('names the year when it is not the current one', () => {
    const line = eventDateLine(
      { id: 'a', start_date: '2031-12-06T20:00:00Z', timezone: 'Europe/Berlin' },
      'en-GB',
      t,
      Date.parse('2026-11-28T12:00:00Z'),
    );
    expect(line).toBe('Sat, 6 Dec 2031');
  });
  it('marks ended and cancelled occurrences', () => {
    expect(
      eventDateLine(
        { id: 'b', start_date: iso(NOW - 10 * 864e5), end_date: iso(NOW - 9 * 864e5) },
        'en-GB',
        t,
      ),
    ).toMatch(/· Ended$/);
    expect(
      eventDateLine({ id: 'c', start_date: iso(NOW + 864e5), status: 'cancelled' }, 'en-GB', t),
    ).toMatch(/· Cancelled$/);
  });
  it('returns null without a usable start date', () => {
    expect(eventDateLine(undefined, 'en', t)).toBeNull();
    expect(eventDateLine({ id: 'd', start_date: 'nope' }, 'en', t)).toBeNull();
  });
});

describe('orderRelatedEvents', () => {
  const now = Date.parse('2026-11-28T12:00:00Z');
  const current = {
    title: 'BUMP CLUB',
    start_date: '2027-03-06T09:00:00Z',
    timezone: 'Australia/Melbourne',
  };
  const dates = new Map([
    ['dup', { id: 'dup', start_date: '2027-03-06T10:00:00Z', timezone: 'Australia/Melbourne' }],
    ['past', { id: 'past', start_date: '2025-03-01T09:00:00Z', end_date: '2025-03-01T14:00:00Z' }],
    ['next', { id: 'next', start_date: '2027-04-03T09:00:00Z', timezone: 'Australia/Melbourne' }],
    ['other', { id: 'other', start_date: '2027-03-06T09:00:00Z' }],
  ]);
  const cards = [
    { id: 'past', title: 'BUMP CLUB' },
    { id: 'dup', title: ' bump club ' },
    { id: 'next', title: 'BUMP CLUB' },
    { id: 'other', title: 'Another party' },
  ];

  it('drops a same-title same-date listing and puts upcoming first', () => {
    expect(orderRelatedEvents(cards, dates, current, now).map((c) => c.id)).toEqual([
      'next',
      'other',
      'past',
    ]);
  });

  it('keeps cards whose dates are not loaded yet', () => {
    expect(orderRelatedEvents(cards, undefined, current, now)).toHaveLength(4);
  });
});
