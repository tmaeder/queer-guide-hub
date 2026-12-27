import { localizedField, type I18nMap } from '@/lib/localizeContent';
import { countryCodeFromName, countryNameFromCode } from '@/lib/localizedCountryName';
import { shortLocationParts } from '@/lib/shortLocation';

/** A `cities` row as needed to translate a place name. */
export interface CityNameRow {
  name: string;
  name_local: string | null;
  name_i18n: I18nMap;
  countries: { code: string | null } | null;
}

export interface ParsedLocation {
  city: string;
  countryCode: string;
}

/** City + country of a stored location, or null when the country is not recognized. */
export function parseLocation(location: string | null | undefined): ParsedLocation | null {
  const parts = shortLocationParts(location);
  if (parts.length !== 2) return null;
  const countryCode = countryCodeFromName(parts[1]);
  return countryCode ? { city: parts[0], countryCode } : null;
}

const same = (a: string | null | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();

/**
 * "Zurich, Switzerland" in the reader's language. Profiles store whatever the
 * geocoder returned in the member's own language, so a list of members would
 * otherwise mix languages. A city we do not hold keeps its stored name.
 */
export function localizedLocation(
  location: string | null | undefined,
  locale: string,
  cities: readonly CityNameRow[],
): string {
  const parts = shortLocationParts(location);
  const parsed = parseLocation(location);
  if (!parsed) {
    const code = parts.length === 1 ? countryCodeFromName(parts[0]) : undefined;
    return (code && countryNameFromCode(code, locale)) || parts.join(', ');
  }
  const inCountry = cities.filter((c) => c.countries?.code === parsed.countryCode);
  const row =
    inCountry.find((c) => same(c.name, parsed.city)) ??
    inCountry.find((c) => same(c.name_local, parsed.city)) ??
    inCountry.find((c) => Object.values(c.name_i18n ?? {}).some((n) => same(n, parsed.city)));
  const city = row ? localizedField(row.name, row.name_i18n, locale) : parsed.city;
  return `${city}, ${countryNameFromCode(parsed.countryCode, locale) ?? parts[1]}`;
}
