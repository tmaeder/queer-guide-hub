/**
 * Hotel pins describe a property, not its city. An unvalidated edit to any
 * part of the location invalidates both halves of the old point.
 */
const LOCATION_FIELDS = [
  'address',
  'city',
  'city_id',
  'state',
  'postal_code',
  'country',
  'country_id',
] as const;

type Values = Record<string, unknown>;
const normalized = (value: unknown) =>
  String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
const owns = (value: Values, key: string) => Object.prototype.hasOwnProperty.call(value, key);

export function validPropertyPoint(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    (lat !== 0 || lng !== 0)
  );
}

export function hotelLocationPatch(
  current: Values,
  patch: Values,
  validatedPosition = false,
): Values {
  const sameCanonical = (key: string) =>
    owns(patch, key) &&
    !!normalized(current[key]) &&
    normalized(current[key]) === normalized(patch[key]);
  const locationChanged = LOCATION_FIELDS.some((field) => {
    if (field === 'city' && sameCanonical('city_id')) return false;
    if (field === 'country' && sameCanonical('country_id')) return false;
    return owns(patch, field) && normalized(current[field]) !== normalized(patch[field]);
  });
  const pointSupplied = owns(patch, 'latitude') || owns(patch, 'longitude');
  if (validatedPosition && validPropertyPoint(patch.latitude, patch.longitude)) return patch;
  if (locationChanged || pointSupplied) return { ...patch, latitude: null, longitude: null };
  return patch;
}

/** Capture only location identity and editor record version for a late resolver reply. */
export function hotelLocationSnapshot(values: Values): Values {
  return Object.fromEntries(
    [...LOCATION_FIELDS, 'latitude', 'longitude', 'id', 'updated_at'].map((key) => [
      key,
      values[key],
    ]),
  );
}

/** A reply to an older address or locality, reset or save must not restore a pin. */
export function matchesHotelLocationSnapshot(current: Values, expected: Values): boolean {
  return Object.entries(expected).every(([key, value]) => Object.is(current[key], value));
}

interface PropertyGeocode {
  center: [number, number];
  properties?: Record<string, unknown>;
}

const COARSE_TYPES = new Set([
  'country',
  'state',
  'county',
  'city',
  'town',
  'village',
  'hamlet',
  'suburb',
  'locality',
  'district',
  'postcode',
  'street',
  'region',
  'municipality',
  'neighbourhood',
  'quarter',
]);
const PROPERTY_TOURISM = new Set([
  'hotel',
  'motel',
  'hostel',
  'guest_house',
  'apartment',
  'resort',
  'chalet',
]);
const nonblank = (value: unknown) => typeof value === 'string' && !!value.trim();

/** Photon ignores the requested Mapbox types; validate actual returned feature precision. */
export function isPropertyGeocode(feature: PropertyGeocode): boolean {
  const [lng, lat] = Array.isArray(feature?.center) ? feature.center : [];
  if (!validPropertyPoint(lat, lng)) return false;
  const p = feature.properties ?? {};
  if (COARSE_TYPES.has(String(p.type ?? '')) || COARSE_TYPES.has(String(p.osm_value ?? '')))
    return false;
  if (nonblank(p.street) && nonblank(p.housenumber)) return true;
  return (
    p.osm_key === 'tourism' && PROPERTY_TOURISM.has(String(p.osm_value ?? '')) && nonblank(p.name)
  );
}
