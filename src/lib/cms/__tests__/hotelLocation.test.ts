import { describe, expect, it } from 'vitest';
import {
  hotelLocationPatch,
  hotelLocationSnapshot,
  isPropertyGeocode,
  matchesHotelLocationSnapshot,
} from '../hotelLocation';

const hotel = {
  id: 'hotel-one',
  updated_at: 'version-1',
  address: 'Old Hotel, 1 First Street',
  city: 'Old Town',
  city_id: 'city-one',
  state: 'Region',
  postal_code: '12345',
  country: 'Country',
  country_id: 'country-one',
  latitude: 45.12,
  longitude: -73.45,
  seo_indexable: true,
  safety_gated: false,
};
const cleared = { latitude: null, longitude: null };

describe('hotel location updates', () => {
  it.each([
    { address: 'New Hotel, 12 Second Street' },
    { address: '' },
    { city: 'New Town' },
    { city_id: 'same-name-different-city' },
    { country_id: 'country-two' },
    { postal_code: '54321' },
    { state: 'Different Region' },
  ])('clears both stale coordinates on %o', (patch) => {
    expect(hotelLocationPatch(hotel, patch)).toEqual({ ...patch, ...cleared });
  });

  it('preserves the pin on non-location edits and no-op locality/address selections', () => {
    expect(hotelLocationPatch(hotel, { website: 'https://example.org' })).toEqual({
      website: 'https://example.org',
    });
    expect(hotelLocationPatch(hotel, { address: '  Old Hotel, 1 First Street ' })).toEqual({
      address: '  Old Hotel, 1 First Street ',
    });
    const canonical = {
      city: 'Canonical Old Town',
      city_id: hotel.city_id,
      country_id: hotel.country_id,
      country: 'COUNTRY',
    };
    expect(hotelLocationPatch(hotel, canonical)).toEqual(canonical);
  });

  it('retains only an explicitly validated finite pair for the same property update', () => {
    const patch = { address: 'New Hotel', latitude: 46.12, longitude: -74.1 };
    expect(hotelLocationPatch(hotel, patch)).toEqual({ ...patch, ...cleared });
    expect(hotelLocationPatch(hotel, patch, true)).toEqual(patch);
    expect(hotelLocationPatch(hotel, { latitude: 46.12 }, true)).toEqual(cleared);
    expect(hotelLocationPatch(hotel, { latitude: 91, longitude: -74 }, true)).toEqual(cleared);
    expect(hotelLocationPatch(hotel, { latitude: 0, longitude: 0 }, true)).toEqual(cleared);
    expect(hotelLocationPatch(hotel, { city: 'Another Town' })).not.toHaveProperty('safety_gated');
    expect(hotelLocationPatch(hotel, { city: 'Another Town' })).not.toHaveProperty('seo_indexable');
  });

  it('rejects a late address resolver reply after locality change, reset, save, or another record', () => {
    const newer = { ...hotel, address: '12 Second Street', latitude: 46.12, longitude: -74.1 };
    const snapshot = hotelLocationSnapshot(newer);
    expect(matchesHotelLocationSnapshot(newer, snapshot)).toBe(true);
    expect(matchesHotelLocationSnapshot({ ...newer, description: 'Other change' }, snapshot)).toBe(
      true,
    );
    expect(matchesHotelLocationSnapshot({ ...newer, city_id: 'new-city' }, snapshot)).toBe(false);
    expect(matchesHotelLocationSnapshot(hotel, snapshot)).toBe(false);
    expect(matchesHotelLocationSnapshot({ ...newer, updated_at: 'version-2' }, snapshot)).toBe(
      false,
    );
    expect(matchesHotelLocationSnapshot({ ...newer, id: 'hotel-two' }, snapshot)).toBe(false);
  });
});

describe('hotel geocoder result precision', () => {
  const point: [number, number] = [-73.45, 45.12];
  it('rejects settlements, street centroids and results without property evidence', () => {
    for (const properties of [
      { type: 'city', name: 'City', city: 'City' },
      { type: 'town', osm_key: 'tourism', osm_value: 'hotel', name: 'City' },
      { type: 'street', street: 'First Street' },
      { type: 'state', street: 'First Street', housenumber: '1' },
      { type: 'house', street: 'First Street' },
      { type: 'house', osm_key: 'amenity', osm_value: 'shop', name: 'Shop' },
      {},
    ])
      expect(isPropertyGeocode({ center: point, properties })).toBe(false);
  });

  it('accepts a numbered street address or explicit named hotel POI, but never invalid coordinates', () => {
    expect(
      isPropertyGeocode({
        center: point,
        properties: { type: 'house', street: 'First Street', housenumber: '1' },
      }),
    ).toBe(true);
    const hotelPoi = { osm_key: 'tourism', osm_value: 'hotel', name: 'Example Hotel' };
    expect(isPropertyGeocode({ center: point, properties: hotelPoi })).toBe(true);
    expect(isPropertyGeocode({ center: [0, 0], properties: hotelPoi })).toBe(false);
    expect(isPropertyGeocode({ center: [181, 40], properties: hotelPoi })).toBe(false);
    expect(isPropertyGeocode({ center: [0, NaN], properties: hotelPoi })).toBe(false);
  });
});
