/**
 * Compact display form of a free-text geocoder location. Autocomplete stores
 * full strings like "59, Zollstrasse, Gewerbeschule, Industriequartier,
 * Zurich, District Zurich, Zurich, 8005, Switzerland" — summaries should read
 * "Zurich, Switzerland". The stored value is untouched; this is display-only.
 */
export function shortLocationParts(location: string | null | undefined): string[] {
  const all = (location ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const parts = all.filter((p) => !/^\d/.test(p)); // drop house numbers + postcodes
  if (parts.length <= 2) return parts;
  const country = parts[parts.length - 1];
  // "Elmshorn, Schleswig-Holstein, Deutschland" is place, state, country: the
  // place comes first. With a house number or postcode in it, the string is a
  // street address and its first part is the street, so keep the last part
  // before the country.
  if (parts.length === 3 && all.length === 3) return [parts[0], country];
  return [parts[parts.length - 2], country];
}

export function shortLocation(location: string | null | undefined): string {
  return shortLocationParts(location).join(', ');
}
