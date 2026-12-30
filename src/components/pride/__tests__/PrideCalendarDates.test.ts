import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrideCalendarEvent } from '@/hooks/usePrideCalendar';
import {
  isPrideDateEstimated,
  prideMonthDay,
  prideRangeLabel,
  prideStartLabel,
} from '@/lib/prideCalendarDates';
import { PrideUpNext } from '../PrideUpNext';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (key: string, fallback?: string, options?: { month: string }) =>
      typeof fallback === 'string'
        ? fallback.replace('{{month}}', options?.month ?? '')
        : key === 'pride.estimated'
          ? 'Date estimated'
          : key,
  }),
}));

const event = (overrides: Partial<PrideCalendarEvent> = {}): PrideCalendarEvent => ({
  id: 'event-synthetic',
  slug: 'event-synthetic',
  title: 'Example Pride',
  start_date: '2027-06-12T00:00:00+00:00',
  end_date: '2027-06-12T23:59:00+00:00',
  city: 'Example',
  city_id: null,
  country: 'PL',
  country_id: null,
  latitude: null,
  longitude: null,
  images: null,
  is_featured: false,
  verification_status: 'unverified',
  description: null,
  pride_subtypes: null,
  ...overrides,
});

// Sanitized public date facts (no source metadata or private records).
const warsaw = event({
  title: 'Warsaw Pride',
  timezone: 'Europe/Warsaw',
  date_status: 'confirmed',
  start_precision: 'day',
  end_precision: 'day',
});
const sanDiego = event({
  title: 'San Diego Pride',
  start_date: '2027-07-17T00:00:00+00:00',
  end_date: '2027-07-18T23:59:00+00:00',
  timezone: 'America/Los_Angeles',
  date_status: 'projected',
  start_precision: null,
  end_precision: null,
});
const midsumma = event({
  start_date: '2027-01-30T23:00:00+00:00',
  end_date: '2027-01-31T04:00:00+00:00',
  timezone: 'Australia/Melbourne',
  date_status: 'confirmed',
  start_precision: null,
  end_precision: null,
});

afterEach(() => vi.useRealTimers());

describe('Pride calendar date presentation', () => {
  it('keeps the confirmed Warsaw date even when listing verification is unverified', () => {
    expect(isPrideDateEstimated(warsaw)).toBe(false);
    expect(prideMonthDay(warsaw)).toEqual({ day: 12, month: 'Jun' });
    expect(prideStartLabel(warsaw)).toBe('Jun 12');
    expect(prideRangeLabel(warsaw)).toBe('Jun 12');
  });

  it('never displays a guessed day for projected San Diego, regardless of surface', () => {
    expect(isPrideDateEstimated({ ...sanDiego, verification_status: 'verified' })).toBe(true);
    expect(prideMonthDay(sanDiego)).toBeNull();
    expect(prideStartLabel(sanDiego)).toBe('Expected July 2027');
    for (const style of ['compact', 'timeline', 'spotlight'] as const) {
      expect(prideRangeLabel(sanDiego, 'en', undefined, style)).toBe('Expected July 2027');
    }
    expect(prideStartLabel(sanDiego, 'de', (month) => `Erwartet: ${month}`)).toBe(
      'Erwartet: Juli 2027',
    );
  });

  it('retains legacy UTC date-only end markers, rather than inventing a third day', () => {
    expect(prideRangeLabel({ ...sanDiego, date_status: 'confirmed' })).toBe('Jul 17 – Jul 18');
  });

  it('converts a timed Australian instant to the venue day, not the UTC or viewer day', () => {
    // The real Midsumma row is a programme child and remains excluded from
    // the umbrella calendar; this is only a date-formatting regression fixture.
    expect(prideMonthDay(midsumma)).toEqual({ day: 31, month: 'Jan' });
    expect(prideRangeLabel(midsumma)).toBe('Jan 31');
  });

  it('keeps month and day together for explicit timed UTC midnight', () => {
    const crossing = event({
      start_date: '2027-02-01T00:00:00+00:00',
      end_date: '2027-02-01T02:00:00+00:00',
      timezone: 'America/Los_Angeles',
      start_precision: 'minute',
      end_precision: 'datetime',
    });
    expect(prideMonthDay(crossing)).toEqual({ day: 31, month: 'Jan' });
    expect(prideRangeLabel(crossing)).toBe('Jan 31');
    expect(
      prideMonthDay({
        ...crossing,
        start_precision: 'date',
        end_precision: 'day',
      }),
    ).toEqual({ day: 1, month: 'Feb' });
  });

  it('preserves mixed precision, calendar days and normal year-crossing range formatting', () => {
    const mixed = event({
      start_date: '2027-12-31T23:30:00+00:00',
      end_date: '2028-01-02T23:59:00+00:00',
      timezone: 'Pacific/Auckland',
      start_precision: 'minute',
      end_precision: 'day',
    });
    expect(prideRangeLabel(mixed)).toBe('Jan 1 – Jan 2');
    const yearCross = event({
      start_date: '2027-12-31T00:00:00+00:00',
      end_date: '2028-01-01T23:59:00+00:00',
      timezone: 'America/Los_Angeles',
    });
    expect(prideRangeLabel(yearCross, 'en', undefined, 'timeline')).toBe(
      'Fri, Dec 31, 2027 – Sat, Jan 1, 2028',
    );
  });

  it('uses proper daylight-saving conversion and UTC fallback for missing or invalid zones', () => {
    const dst = event({
      start_date: '2027-03-14T04:30:00+00:00',
      end_date: null,
      timezone: 'America/New_York',
      start_precision: 'minute',
    });
    expect(prideStartLabel(dst)).toBe('Mar 13');
    expect(prideStartLabel({ ...dst, timezone: null })).toBe('Mar 14');
    expect(prideStartLabel({ ...dst, timezone: 'Invalid/Zone' })).toBe('Mar 14');
    expect(prideStartLabel({ ...dst, start_date: 'invalid' })).toBe('');
    expect(prideMonthDay({ ...dst, start_date: 'invalid' })).toBeNull();
  });

  it('uses the original verification fallback only for unset or unknown date status', () => {
    expect(isPrideDateEstimated({ ...warsaw, date_status: null })).toBe(true);
    expect(
      isPrideDateEstimated({
        ...warsaw,
        date_status: undefined,
        verification_status: 'verified',
      }),
    ).toBe(false);
    expect(isPrideDateEstimated({ ...warsaw, date_status: 'unknown' })).toBe(true);
  });

  it('renders the actual up-next card with projected month only and no exact-day countdown', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-07-16T00:00:00Z'));
    const html = renderToStaticMarkup(createElement(PrideUpNext, { events: [sanDiego] }));
    expect(html).toContain('Expected July 2027');
    expect(html).toContain('Date estimated');
    expect(html).not.toContain('>17<');
    expect(html).not.toContain('pride.upNext.tomorrow');
  });

  it('renders confirmed up-next cards without the false estimated flag', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T00:00:00Z'));
    const html = renderToStaticMarkup(createElement(PrideUpNext, { events: [warsaw] }));
    expect(html).toContain('>12<');
    expect(html).toContain('>Jun<');
    expect(html).not.toContain('Date estimated');
  });
});
