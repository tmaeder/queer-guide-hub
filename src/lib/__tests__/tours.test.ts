import { describe, expect, it } from 'vitest';
import {
  EMPTY_TOUR_FILTERS,
  parseTourFilters,
  tourFiltersToParams,
  tourSchedule,
  tourPrice,
  tourDestinationLabel,
  type TourDeparture,
} from '@/lib/tours';
import manifest from '../../../docs/research/trips-tours-20261215.json';

const trip = manifest.items[0] as TourDeparture;

describe('tour source data and filters', () => {
  it('keeps 21 sources, unique departures and honest date precision', () => {
    expect(manifest.items).toHaveLength(822);
    expect(new Set(manifest.items.map((item) => item.source_name)).size).toBe(21);
    expect(new Set(manifest.items.map((item) => item.source_key)).size).toBe(822);
    expect(manifest.items.filter((item) => item.starts_on)).toHaveLength(470);
    for (const item of manifest.items) {
      expect(new URL(item.source_url).protocol).toBe('https:');
      expect(new URL(item.image_url).protocol).toBe('https:');
      expect(item.image_url).not.toMatch(/logo|header_image1\.png/i);
      expect(item.image_metadata.credit).not.toBe('');
      if (item.starts_on && item.ends_on) expect(item.ends_on >= item.starts_on).toBe(true);
      if (item.price_from != null) expect(item.currency).toMatch(/^[A-Z]{3}$/);
      if (item.announced_month) expect(item.starts_on).toBeNull();
    }
    const guide = manifest.items.find((item) => item.source_name === 'Nomadic Boys')!;
    expect(guide.tour_type).toBe('travel_guide');
    expect(guide.starts_on).toBeNull();
  });

  it('round-trips shareable filters and rejects invalid choices', () => {
    const filters = {
      ...EMPTY_TOUR_FILTERS,
      month: '2028-07',
      q: 'Lapland',
      audience: 'trans_nonbinary',
      operator: 'Queer Connect Travel',
      available: true,
    };
    expect(parseTourFilters(tourFiltersToParams(filters))).toEqual(filters);
    expect(
      parseTourFilters(
        new URLSearchParams(
          'month=2027-99&type=nope&audience=nope&length=nope&when=past&available=1',
        ),
      ),
    ).toMatchObject({
      month: '',
      type: '',
      audience: '',
      length: '',
      available: false,
      when: 'past',
    });
  });

  it('keeps month-only schedules distinct from invented days', () => {
    const announced = manifest.items.find(
      (item) => item.announced_month === '2028-04',
    ) as TourDeparture;
    expect(tourSchedule(announced, 'en')).toBe('April 2028');
    expect(
      tourSchedule(
        manifest.items.find((item) => item.source_name === 'Nomadic Boys') as TourDeparture,
        'en',
      ),
    ).toBeNull();
    expect(tourSchedule(trip, 'en')).toContain('2026');
    expect(tourPrice(trip, 'en')).toContain('7,195');
  });
});

describe('tour currency and language integration', () => {
  const priced = { ...trip, price_from: 100, currency: 'EUR' };
  it('converts source currency through USD using selected currency', () => {
    expect(tourPrice(priced, 'en', 'CHF', { EUR: 1.2, CHF: 1.5 })).toBe('≈ CHF 80');
    expect(tourPrice(priced, 'en', 'USD', { EUR: 1.2 })).toBe('≈ USD 120');
    expect(tourPrice(priced, 'de', 'EUR')).toBe('100 EUR');
  });
  it('keeps operator currency when an exchange rate is absent or invalid', () => {
    expect(tourPrice(priced, 'en', 'CHF', { EUR: 1.2 })).toBe('EUR 100');
    expect(tourPrice(priced, 'en', 'CHF', { EUR: 0, CHF: 1 })).toBe('EUR 100');
    expect(tourPrice({ ...priced, price_from: null }, 'en', 'CHF')).toBeNull();
  });
  it('localizes destination labels without changing filter values', () => {
    expect(tourDestinationLabel('Germany', 'de')).toBe('Deutschland');
    expect(tourDestinationLabel('Cape Town', 'de')).toBe('Cape Town');
    expect(
      tourDestinationLabel('Scotland', 'de', (key) =>
        key === 'events.tour.destinationNames.scotland' ? 'Schottland' : key,
      ),
    ).toBe('Schottland');
  });
});
