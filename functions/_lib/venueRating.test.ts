import { describe, expect, it } from 'vitest';
import { venueRatingOutOf5 } from './detail';

describe('venueRatingOutOf5', () => {
  it('puts Foursquare (out of 10) on the 5-point scale before averaging', () => {
    expect(venueRatingOutOf5({ foursquare_rating: 8.6 })).toEqual({ value: 4.3, sources: 1 });
    expect(venueRatingOutOf5({ foursquare_rating: 8, tripadvisor_rating: 4.5 })).toEqual({
      value: 4.25,
      sources: 2,
    });
  });
  it('ignores tomtom_rating, which was never a rating', () => {
    expect(venueRatingOutOf5({ tomtom_rating: 2.6 })).toBeNull();
  });
  it('drops out-of-range values', () => {
    expect(venueRatingOutOf5({ tripadvisor_rating: 9 })).toBeNull();
  });
});
