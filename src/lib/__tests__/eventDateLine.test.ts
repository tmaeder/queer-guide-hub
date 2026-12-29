import { describe, expect, it } from 'vitest';
import { eventDateLine, eventDayKey, orderRelatedEvents } from '@/lib/eventDateLine';
import type { EventDateRow } from '@/hooks/useEventDates';

const t = (_k: string, f: string, options?: { month: string }) =>
  options ? f.replace('{{month}}', options.month) : f;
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
  it('keeps date-only Bears at the Woods days independent of western venue timezone', () => {
    const row = {
      id: 'bears-2',
      start_date: '2027-07-30T00:00:00Z',
      end_date: '2027-08-01T00:00:00Z',
      timezone: 'America/New_York',
      date_status: 'confirmed',
    };
    expect(eventDateLine(row, 'en-GB', t, Date.parse('2026-12-28T12:00:00Z'))).toBe(
      'Fri, 30 Jul 2027',
    );
    expect(eventDayKey(row)).toBe('2027-07-30');
    expect(
      eventDayKey({ ...row, start_date: '2027-09-10T00:00:00Z', end_date: '2027-09-12T00:00:00Z' }),
    ).toBe('2027-09-10');
  });
  it('keeps a real timed midnight-UTC event on the previous venue-local date', () => {
    const row = {
      id: 'timed',
      start_date: '2027-01-01T00:00:00Z',
      end_date: '2027-01-01T02:00:00Z',
      timezone: 'America/New_York',
    };
    expect(eventDayKey(row)).toBe('2026-12-31');
    expect(eventDateLine(row, 'en-GB', t, Date.parse('2026-12-28T12:00:00Z'))).toBe('Thu 31 Dec');
  });
  it('uses explicit timed UTC midnight without an end for the previous local date', () => {
    const row = {
      id: 'timed',
      start_date: '2027-02-14T00:00:00Z',
      timezone: 'America/Chicago',
      start_date_precision: 'minute',
    };
    expect(eventDayKey(row)).toBe('2027-02-13');
    expect(eventDateLine(row, 'en-GB', t, Date.parse('2027-02-01T12:00:00Z'))).toBe('Sat 13 Feb');
  });

  it('keeps explicit pending day precision without exposing an invented day for projected events', () => {
    const row = {
      id: 'pending',
      start_date: '2027-07-30T01:00:00Z',
      timezone: 'America/New_York',
      start_date_precision: 'day',
      start_time_status: 'pending',
    };
    expect(eventDayKey(row)).toBe('2027-07-30');
    expect(eventDateLine(row, 'en-GB', t, Date.parse('2026-12-28T12:00:00Z'))).toBe(
      'Fri, 30 Jul 2027',
    );
    const projected = { ...row, date_status: 'projected' };
    expect(eventDayKey(projected)).toBeNull();
    expect(eventDateLine(projected, 'en-GB', t, Date.parse('2026-12-28T12:00:00Z'))).toBe(
      'Expected July 2027',
    );
  });
  it('keeps the AgendaQ Le Belgica schedule link without its 2022–2027 live/date claim', () => {
    const row = {
      id: 'le-belgica',
      start_date: '2022-11-02T17:00:00Z',
      end_date: '2027-07-01T01:00:00Z',
      timezone: 'Europe/Brussels',
      date_status: 'confirmed',
      schedule_source: 'agendaq-raw',
      schedule_kind: 'recurrence',
    };
    const now = Date.parse('2026-12-29T06:00:00Z');
    expect(eventDateLine(row, 'en-GB', t, now)).toBeNull();
    expect(eventDayKey(row)).toBeNull();
    expect(eventDateLine({ ...row, status: 'cancelled' }, 'en-GB', t, now)).toBe('Cancelled');
    expect(eventDateLine({ ...row, schedule_kind: 'single' }, 'en-GB', t, now)).toMatch(/On now$/);
    const next = { id: 'next', start_date: '2026-12-30T17:00:00Z' };
    expect(
      orderRelatedEvents(
        [
          { id: 'le-belgica', title: 'Le Belgica' },
          { id: 'next', title: 'Next night' },
        ],
        new Map<string, EventDateRow>([
          [row.id, row],
          [next.id, next],
        ]),
        { title: 'Le Belgica', start_date: row.start_date },
        now,
      ).map((c) => c.id),
    ).toEqual(['next', 'le-belgica']);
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

  it('does not drop a different date-only occurrence as a timezone-shifted duplicate', () => {
    const current = {
      title: 'Bears',
      start_date: '2027-07-29T20:00:00Z',
      end_date: '2027-07-29T23:00:00Z',
      timezone: 'America/New_York',
    };
    const rows = new Map([
      [
        'date-only',
        {
          id: 'date-only',
          start_date: '2027-07-30T00:00:00Z',
          end_date: '2027-08-01T00:00:00Z',
          timezone: 'America/New_York',
        },
      ],
      [
        'duplicate',
        {
          id: 'duplicate',
          start_date: '2027-07-29T20:00:00Z',
          end_date: '2027-07-29T23:00:00Z',
          timezone: 'America/New_York',
        },
      ],
    ]);
    expect(
      orderRelatedEvents(
        [
          { id: 'date-only', title: 'Bears' },
          { id: 'duplicate', title: 'Bears' },
        ],
        rows,
        current,
        now,
      ).map((c) => c.id),
    ).toEqual(['date-only']);
  });

  it('drops the same timed local-day duplicate but keeps the next date-only occurrence', () => {
    const current = {
      title: 'Night',
      start_date: '2027-02-14T00:00:00Z',
      timezone: 'America/Chicago',
      start_date_precision: 'minute',
    };
    const rows = new Map([
      [
        'same',
        {
          id: 'same',
          start_date: '2027-02-14T01:00:00Z',
          timezone: 'America/Chicago',
          start_date_precision: 'minute',
        },
      ],
      [
        'next',
        {
          id: 'next',
          start_date: '2027-02-14T00:00:00Z',
          timezone: 'America/Chicago',
          start_date_precision: 'day',
        },
      ],
    ]);
    expect(
      orderRelatedEvents(
        [
          { id: 'same', title: 'Night' },
          { id: 'next', title: 'Night' },
        ],
        rows,
        current,
        now,
      ).map((c) => c.id),
    ).toEqual(['next']);
  });

  it('keeps cards whose dates are not loaded yet', () => {
    expect(orderRelatedEvents(cards, undefined, current, now)).toHaveLength(4);
  });
});
