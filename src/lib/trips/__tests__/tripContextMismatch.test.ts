import { describe, expect, it } from 'vitest';
import { mismatchMessage, tripContextMismatch } from '@/lib/trips/tripContextMismatch';

const t = (_k: string, fallback: string, values?: Record<string, string>) =>
  fallback.replace(/\{\{(\w+)\}\}/g, (_, k: string) => values?.[k] ?? '');

const trip = {
  title: 'Sydney 2027',
  start_date: '2027-03-01',
  end_date: '2027-03-10',
  primary_country_id: 'au',
  primary_city_name: 'Sydney',
};

describe('tripContextMismatch', () => {
  it('flags a different country and non-overlapping dates', () => {
    const entity = {
      type: 'event' as const,
      id: 'e',
      name: 'Party',
      country_id: 'us',
      start_date: '2031-01-15T20:00:00Z',
      place_label: 'Fort Lauderdale',
    };
    const m = tripContextMismatch(trip, entity);
    expect(m).toEqual({ place: true, dates: true });
    expect(mismatchMessage(t, trip, entity, m!, 'en-GB')).toBe(
      'Your trip “Sydney 2027” is Mar 2027 in Sydney — this is Jan 2031 in Fort Lauderdale.',
    );
  });

  it('explains a place mismatch for an undated item (hotel)', () => {
    const hotel = {
      type: 'hotel' as const,
      id: 'h',
      name: 'Agustin',
      country_id: 'us',
      place_label: 'Miami',
    };
    const m = tripContextMismatch(trip, hotel);
    expect(m).toEqual({ place: true, dates: false });
    expect(mismatchMessage(t, trip, hotel, m!, 'en-GB')).toBe(
      'Your trip “Sydney 2027” is in Sydney — this is in Miami.',
    );
  });

  it('is quiet when the item fits, or when either side is unknown', () => {
    expect(
      tripContextMismatch(trip, {
        type: 'event',
        id: 'e',
        name: 'Mardi Gras',
        country_id: 'au',
        start_date: '2027-03-05T09:00:00Z',
      }),
    ).toBeNull();
    expect(tripContextMismatch(trip, { type: 'venue', id: 'v', name: 'Bar' })).toBeNull();
    expect(
      tripContextMismatch(
        { ...trip, start_date: null, end_date: null, primary_country_id: null },
        { type: 'event', id: 'e', name: 'X', country_id: 'us', start_date: '2031-01-01' },
      ),
    ).toBeNull();
  });
});
