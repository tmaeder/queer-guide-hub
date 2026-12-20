/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';

const coverCredit = vi.hoisted(() => ({ data: null as null | Record<string, string> }));
vi.mock('@/hooks/useVenueCoverCredit', () => ({ useVenueCoverCredit: () => coverCredit }));
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';

import {
  getPriceRange,
  formatHours,
  hasUsableHours,
  buildVenueBreadcrumbs,
  groupHoursRows,
  VenueBodyLead,
} from '../VenueDetail.parts';
import type { VenueWithRelations } from '../VenueDetail.parts';

const render = (node: unknown) => renderToStaticMarkup(node as ReactElement);

describe('VenueDetail.parts', () => {
  it('getPriceRange handles null', () => {
    expect(getPriceRange(null)).toBeDefined();
  });
  it('getPriceRange handles number', () => {
    expect(getPriceRange(2)).toBe('$$');
  });

  describe('hasUsableHours', () => {
    it('returns false for null / non-object / empty', () => {
      expect(hasUsableHours(null)).toBe(false);
      expect(hasUsableHours(undefined)).toBe(false);
      expect(hasUsableHours('not-an-object')).toBe(false);
      expect(hasUsableHours({})).toBe(false);
    });
    it('returns false when every day is empty / "Closed"', () => {
      expect(
        hasUsableHours({ monday: '', tuesday: 'Closed', wednesday: '   ', thursday: 'closed' }),
      ).toBe(false);
    });
    it('returns true when at least one day has a string value', () => {
      expect(hasUsableHours({ monday: '9am-5pm' })).toBe(true);
    });
    it('returns true when at least one day has open + close', () => {
      expect(hasUsableHours({ tuesday: { open: '0900', close: '1700' } })).toBe(true);
    });
  });

  describe('buildVenueBreadcrumbs (D5)', () => {
    const baseVenue = { id: 'v1', name: 'Test Venue' } as VenueWithRelations;
    const t = ((_k: string, d: string) => d) as never;

    it('returns undefined for null venue', () => {
      expect(buildVenueBreadcrumbs(null, t)).toBeUndefined();
    });
    it('omits country segment when countries FK is null', () => {
      const trail = buildVenueBreadcrumbs(
        {
          ...baseVenue,
          countries: null,
          country: 'CH',
          cities: null,
          city: 'Zürich',
        } as VenueWithRelations,
        t,
      );
      expect(trail).toEqual([{ label: 'Venues', href: '/venues' }, { label: 'Test Venue' }]);
      // The ISO code from the raw text column must NOT leak through.
      expect(JSON.stringify(trail)).not.toContain('"CH"');
      expect(JSON.stringify(trail)).not.toContain('Zürich');
    });
    it('renders joined country + city when FKs are present', () => {
      const trail = buildVenueBreadcrumbs(
        {
          ...baseVenue,
          countries: { id: 'c1', slug: 'switzerland', name: 'Switzerland' },
          cities: { id: 'ci1', slug: 'zurich', name: 'Zürich' },
        } as VenueWithRelations,
        t,
      );
      expect(trail).toEqual([
        { label: 'Venues', href: '/venues' },
        { label: 'Switzerland', href: '/country/switzerland' },
        { label: 'Zürich', href: '/city/zurich' },
        { label: 'Test Venue' },
      ]);
    });
    it('renders country only when city FK is null', () => {
      const trail = buildVenueBreadcrumbs(
        {
          ...baseVenue,
          countries: { id: 'c1', slug: 'germany', name: 'Germany' },
          cities: null,
        } as VenueWithRelations,
        t,
      );
      expect(trail).toEqual([
        { label: 'Venues', href: '/venues' },
        { label: 'Germany', href: '/country/germany' },
        { label: 'Test Venue' },
      ]);
    });
  });

  describe('formatHours', () => {
    it('renders "Hours not available" for empty input', () => {
      const html = render(formatHours({}));
      expect(html).toContain('Hours not available');
    });
    it('renders the "Hours not available" branch when every day is closed', () => {
      const html = render(
        formatHours({
          monday: 'Closed',
          tuesday: '',
          wednesday: null as unknown as string,
        }),
      );
      expect(html).toContain('Hours not available');
      expect(html).not.toContain('Mon');
    });
    it('formats object-shape hours as HH:MM–HH:MM', () => {
      const html = render(
        formatHours({
          monday: { open: '0900', close: '1700' },
        }),
      );
      expect(html).toContain('09:00–17:00');
      expect(html).toContain('Mon');
      // Missing days render as Closed
      expect(html).toContain('Closed');
    });
    it('renders string-shape hours verbatim', () => {
      const html = render(formatHours({ monday: '9am-5pm' }));
      expect(html).toContain('9am-5pm');
    });
    it('prefers `regular` over `display`', () => {
      const html = render(
        formatHours({
          display: 'Mon-Fri 10:00-18:00; Sat 12:00-22:00',
          regular: [{ day: 1, open: '1000', close: '1800' }],
        }),
      );
      expect(html).not.toContain('Mon-Fri 10:00-18:00');
      expect(html).toContain('10:00–18:00');
      // Consecutive days with the same hours share a row: Mon open, Tue–Sun closed.
      const rows = [...html.matchAll(/font-bold">([^<]+)<\/span><span[^>]*>([^<]+)</g)].map((m) => [
        m[1],
        m[2],
      ]);
      expect(rows).toEqual([
        ['Mon', '10:00–18:00'],
        ['Tue–Sun', 'Closed'],
      ]);
    });
    it('rejoins Google midnight splits onto the day the shift starts (Eagle NYC)', () => {
      // Real `venues.hours` for /venue/the-eagle. Its `display` is wrong
      // (Wed–Sun 00:00–04:00 only); `regular` says Tue–Sun open 22:00/17:00
      // until 04:00, stored as two windows split at midnight.
      const html = render(
        formatHours({
          display: 'Mon 12:00 AM-4:00 AM; Tue 10:00 PM-12:00 AM; Wed-Sun 12:00 AM-4:00 AM',
          regular: [
            { day: 1, open: '0000', close: '0400' },
            { day: 2, open: '2200', close: '+0000' },
            { day: 3, open: '0000', close: '0400' },
            { day: 3, open: '2200', close: '+0000' },
            { day: 4, open: '0000', close: '0400' },
            { day: 4, open: '2200', close: '+0000' },
            { day: 5, open: '0000', close: '0400' },
            { day: 5, open: '2200', close: '+0000' },
            { day: 6, open: '0000', close: '0400' },
            { day: 6, open: '2200', close: '+0000' },
            { day: 7, open: '0000', close: '0400' },
            { day: 7, open: '1700', close: '+0000' },
          ],
        }),
      );
      const rows = [...html.matchAll(/font-bold">([^<]+)<\/span><span[^>]*>([^<]+)</g)].map((m) => [
        m[1],
        m[2],
      ]);
      // Tue–Sat share their hours and collapse to one row; Sun differs.
      expect(rows).toEqual([
        ['Mon', 'Closed'],
        ['Tue–Sat', '22:00–04:00'],
        ['Sun', '17:00–04:00'],
      ]);
      expect(html).not.toContain('12:00 AM');
    });
    it('does not merge a real early-morning window or a 24h day', () => {
      const html = render(
        formatHours({
          regular: [
            { day: 2, open: '2200', close: '+0000' },
            { day: 3, open: '0000', close: '+0000' }, // open all day
          ],
        }),
      );
      expect(html).toContain('22:00–00:00 (next day)');
    });
    it('splits a `;`-separated display into one row per segment when no regular', () => {
      const html = render(formatHours({ display: 'Mon 12:00 AM-4:00 AM; Wed-Sun 10 PM-4 AM' }));
      expect(html).toContain('font-bold">Wed-Sun<');
      expect(html).toContain('10 PM-4 AM');
    });
    it('keeps free-text display as a paragraph', () => {
      const html = render(formatHours({ display: '22-4, Sun 16-4h' }));
      expect(html).toContain('<p');
      expect(html).toContain('22-4, Sun 16-4h');
    });
    it('renders from `regular` array (ISO day 1=Mon) when display absent', () => {
      const html = render(
        formatHours({
          regular: [
            { day: 1, open: '0900', close: '1700' },
            { day: 1, open: '1900', close: '2300' }, // split shift
            { day: 7, open: '1200', close: '2000' }, // Sun
          ],
        }),
      );
      expect(html).toContain('09:00–17:00, 19:00–23:00');
      expect(html).toContain('12:00–20:00');
      expect(html).toContain('Mon');
      expect(html).toContain('Sun');
    });
    it('handles next-day overflow times ("+0100")', () => {
      const html = render(
        formatHours({
          regular: [{ day: 6, open: '1500', close: '+0100' }],
        }),
      );
      expect(html).toContain('15:00');
      expect(html).toContain('01:00 (next day)');
    });
    it('hasUsableHours recognises the {display,regular} shape', () => {
      expect(hasUsableHours({ display: 'Mon 10-5' })).toBe(true);
      expect(hasUsableHours({ regular: [{ day: 1, open: '0900', close: '1700' }] })).toBe(true);
      expect(hasUsableHours({ display: '', regular: [] })).toBe(false);
    });
    it('never renders "[object Object]"', () => {
      const html = render(
        formatHours({
          monday: { open: '0900', close: '1700' },
          tuesday: { open: '1000', close: '2200' },
        }),
      );
      expect(html).not.toContain('[object Object]');
    });
  });
});

describe('groupHoursRows', () => {
  const week = (opens: string[]) =>
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, i) => ({ day, open: opens[i] }));

  it('collapses five identical weekdays into one row (Atlanta Eagle)', () => {
    const h = '15:00–03:00 (next day)';
    expect(groupHoursRows(week([h, h, h, h, h, '13:00–03:00', '13:00–00:00']))).toEqual([
      { day: 'Mon–Fri', open: h },
      { day: 'Sat', open: '13:00–03:00' },
      { day: 'Sun', open: '13:00–00:00' },
    ]);
  });

  it('only merges CONSECUTIVE days, so the week stays in order', () => {
    expect(groupHoursRows(week(['A', 'B', 'A', 'A', 'B', 'B', 'A']))).toEqual([
      { day: 'Mon', open: 'A' },
      { day: 'Tue', open: 'B' },
      { day: 'Wed–Thu', open: 'A' },
      { day: 'Fri–Sat', open: 'B' },
      { day: 'Sun', open: 'A' },
    ]);
  });

  it('leaves a week with no repeats alone', () => {
    const rows = week(['1', '2', '3', '4', '5', '6', '7']);
    expect(groupHoursRows(rows)).toEqual(rows);
  });
});

describe('VenueBodyLead', () => {
  const base = {
    id: 'v1',
    name: 'Atlanta Eagle',
    images: [],
    logo_url: null,
    cities: { name: 'Atlanta' },
    countries: { name: 'United States', lgbti_criminalization: null },
  } as unknown as VenueWithRelations;

  it('never stretches a logo into the hero photo frame', () => {
    const html = renderToStaticMarkup(
      <VenueBodyLead venue={{ ...base, logo_url: 'https://img.example/logo.png' }} />,
    );
    expect(html).not.toContain('<figure');
    expect(html).toContain('logo.png');
  });

  it('uses the hero frame for a real photograph', () => {
    const html = renderToStaticMarkup(
      <VenueBodyLead
        venue={{
          ...base,
          images: ['https://img.example/room.jpg'],
          logo_url: 'https://img.example/logo.png',
        }}
      />,
    );
    expect(html).toContain('<figure');
    expect(html).toContain('room.jpg');
  });

  it('keeps the story without repeating a cover moved to the masthead', () => {
    const html = renderToStaticMarkup(
      <VenueBodyLead
        showMedia={false}
        venue={{ ...base, images: ['https://img.example/room.jpg'] }}
      >
        <p>About this venue</p>
      </VenueBodyLead>,
    );
    expect(html).toContain('About this venue');
    expect(html).not.toContain('<figure');
  });

  it('credits the cover photo it belongs to, and no other', () => {
    coverCredit.data = {
      url: 'https://img.queer.guide/venue-images/a.jpg',
      attribution: 'Jane Doe',
      license: 'CC BY-SA 4.0',
      source: 'wikimedia',
    };
    const own = renderToStaticMarkup(
      <VenueBodyLead venue={{ ...base, images: ['https://img.queer.guide/venue-images/a.jpg'] }} />,
    );
    expect(own).toContain('Jane Doe · CC BY-SA 4.0 · via Wikimedia Commons');
    const other = renderToStaticMarkup(
      <VenueBodyLead venue={{ ...base, images: ['https://img.example/room.jpg'] }} />,
    );
    expect(other).not.toContain('Jane Doe');
    coverCredit.data = null;
  });
});

describe('venue local time + open now', () => {
  it('reads the weekday in the venue timezone, not the reader’s', async () => {
    const { venueLocalNow } = await import('@/pages/VenueDetail.parts');
    // 2026-11-18 03:00 UTC is still Tuesday evening in New York.
    const now = new Date('2026-11-18T03:00:00Z');
    expect(venueLocalNow('America/New_York', now)).toEqual({ dayIndex: 1, minutes: 22 * 60 });
    expect(venueLocalNow(null, now)).toBeNull();
  });

  it('counts an overnight window from the previous day', async () => {
    const { isOpenNow } = await import('@/pages/VenueDetail.parts');
    const regular = [{ day: 2, open: '2200', close: '+0300' }];
    expect(isOpenNow(regular, { dayIndex: 2, minutes: 60 })).toBe(true); // Wed 01:00
    expect(isOpenNow(regular, { dayIndex: 2, minutes: 4 * 60 })).toBe(false);
    expect(isOpenNow(regular, { dayIndex: 1, minutes: 23 * 60 })).toBe(true); // Tue 23:00
  });
});

describe('formatHours reads every structured shape', () => {
  // Pennylane, Dublin, as stored: `weekly`, not `regular`.
  const weekly = {
    weekly: [
      { day: 'MO', start: '17:00', end: '23:30' },
      { day: 'SA', start: '16:00', end: '00:30' },
    ],
  };

  it('renders a table for `weekly` rows', () => {
    const html = render(formatHours(weekly));
    expect(html).toContain('17:00–23:30');
    expect(html).not.toContain('Hours not available');
  });

  it('shows open now for `weekly` in the venue timezone', () => {
    // Saturday 2026-12-19 20:00 in Dublin (UTC+0 in winter).
    const html = render(formatHours(weekly, 'Europe/Dublin', new Date('2026-12-19T20:00:00Z')));
    expect(html).toContain('data-testid="venue-open-now"');
    expect(html).toContain('Open now');
  });

  it('renders a table for day-key rows', () => {
    const html = render(formatHours({ mon: '3pm–2am', tue: 'Closed' }));
    expect(html).toContain('Mon');
    expect(html).not.toContain('Hours not available');
  });
});
