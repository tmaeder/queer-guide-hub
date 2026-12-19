import { describe, it, expect } from 'vitest';
import { buildVenueMeta, buildVenueJsonLd, venueAddressParts } from '../VenueDetail.meta';
import { formatStreetLine } from '@/lib/addressFormat';

describe('buildVenueMeta', () => {
  it('builds meta for minimal venue', () => {
    const meta = buildVenueMeta({ id: 'v1', name: 'X', category: 'bar', slug: 'x' } as never);
    expect(meta.title).toBeTruthy();
    expect(typeof meta.canonicalPath).toBe('string');
  });
});

describe('venue community rating metadata', () => {
  it('describes a zero rating with the actual 0–5 range', () => {
    const ld = buildVenueJsonLd({ id: 'v1', name: 'X', category: 'bar', slug: 'x' } as never, {
      ratingValue: 0,
      ratingCount: 1,
    });
    expect(ld.aggregateRating).toEqual({
      '@type': 'AggregateRating',
      worstRating: 0,
      bestRating: 5,
      ratingValue: 0,
      ratingCount: 1,
    });
  });
  it('omits an aggregate when nobody has rated the venue', () => {
    const ld = buildVenueJsonLd({ id: 'v1', name: 'X', category: 'bar', slug: 'x' } as never, {
      ratingValue: 0,
      ratingCount: 0,
    });
    expect(ld).not.toHaveProperty('aggregateRating');
  });
});

describe('venue PostalAddress', () => {
  const base = { id: 'v1', name: 'X', category: 'bar', slug: 'x' };
  const noRating = { ratingValue: 0, ratingCount: 0 };
  const structured = {
    ...base,
    address: '475 santa fe dr denver',
    street: 'Santa Fe Drive',
    house_number: '475',
    countries: {
      id: 'c',
      name: 'United States',
      code: 'US',
      equality_score: null,
      lgbti_criminalization: null,
    },
  };

  it('uses the formatted street line once the templates have loaded', () => {
    const line = formatStreetLine(venueAddressParts(structured as never));
    expect(line).toBe('475 Santa Fe Drive');
    const ld = buildVenueJsonLd(structured as never, noRating, line);
    expect((ld.address as Record<string, string>).streetAddress).toBe('475 Santa Fe Drive');
  });

  it('carries the free text until then', () => {
    const ld = buildVenueJsonLd(structured as never, noRating);
    expect((ld.address as Record<string, string>).streetAddress).toBe('475 santa fe dr denver');
  });

  it('passes the linked city and the country code to the formatter', () => {
    expect(
      venueAddressParts({
        ...structured,
        city: 'denver co',
        cities: { id: 'c1', name: 'Denver' },
      } as never),
    ).toMatchObject({
      city: 'Denver',
      countryCode: 'US',
      houseNumber: '475',
      street: 'Santa Fe Drive',
    });
  });
});
