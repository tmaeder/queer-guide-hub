import { localizedField, type I18nMap } from '@/lib/localizeContent';
import { countryCodeFromName, countryNameFromCode } from '@/lib/localizedCountryName';

/** A `cities` row as needed to recognize and translate a place name. */
export interface CityNameRow {
  name: string;
  name_local: string | null;
  name_i18n: I18nMap;
  countries: { code: string | null } | null;
}

export interface ParsedLocation {
  countryCode: string;
  /** Parts that may be the city, in the order the geocoder wrote them. */
  candidates: string[];
  /** Shown when none of the candidates is a city we hold. */
  fallbackCity: string | null;
}

/**
 * Members' locations are free text from a geocoder: "Zürich, Schweiz",
 * "Elmshorn, Schleswig-Holstein, Deutschland" or a whole street address such as
 * "59, Zollstrasse, Gewerbeschule, Zurich, District Zurich, Zurich, 8031,
 * Switzerland". Null when the last part is not a country.
 */
export function parseLocation(location: string | null | undefined): ParsedLocation | null {
  const all = (location ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const countryCode = countryCodeFromName(all.at(-1));
  if (!countryCode) return null;

  const words = all.slice(0, -1).filter((p) => !/^\d/.test(p)); // no house numbers, postcodes
  const isAddress = words.length < all.length - 1;
  // An address starts with its street, which is never the city.
  const candidates = [...new Set(isAddress && words.length > 1 ? words.slice(1) : words)];
  // "town, country" and "town, state, country" name the town first. In anything
  // longer the parts cannot be told apart, and guessing could print a street or
  // a state, so only the country is shown.
  const townFirst = isAddress ? candidates.length === 1 : words.length <= 2;
  return { countryCode, candidates, fallbackCity: (townFirst && candidates[0]) || null };
}

const same = (a: string | null | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();

/**
 * "City, country" in the reader's language, without street or state. Profiles
 * store the geocoder text in the member's own language, so a list of members
 * would otherwise mix languages. Text without a recognizable country is
 * something the member typed and stays as it is.
 */
export function localizedLocation(
  location: string | null | undefined,
  locale: string,
  cities: readonly CityNameRow[],
): string {
  const parsed = parseLocation(location);
  if (!parsed) return (location ?? '').trim();

  const inCountry = cities.filter((c) => c.countries?.code === parsed.countryCode);
  const findRow = (city: string) =>
    inCountry.find((c) => same(c.name, city)) ??
    inCountry.find((c) => same(c.name_local, city)) ??
    inCountry.find((c) => Object.values(c.name_i18n ?? {}).some((n) => same(n, city)));
  const row = parsed.candidates.map(findRow).find(Boolean);

  const city = row ? localizedField(row.name, row.name_i18n, locale) : parsed.fallbackCity;
  const country = countryNameFromCode(parsed.countryCode, locale) ?? parsed.countryCode;
  return city ? `${city}, ${country}` : country;
}
