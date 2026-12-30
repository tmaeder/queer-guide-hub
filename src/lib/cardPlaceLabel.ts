import {
  countryCodeFromName,
  countryNameFromCode,
  localizedCountryName,
} from './localizedCountryName';

const key = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

interface CardPlace {
  city?: string | null;
  state?: string | null;
  /** ISO alpha-2 code or a country name. */
  country?: string | null;
}

/**
 * One line that says where something is, without saying it twice.
 *
 * The region is shown when it adds something ("Munich, Bavaria"). A city that
 * is its own region (Berlin, New York, Tokyo) or a row whose `state` holds the
 * country gets the country instead: "Berlin, Germany", never "Berlin, Berlin".
 * City-states print once ("Singapore").
 */
export function cardPlaceLabel({ city, state, country }: CardPlace, locale: string): string {
  const c = city?.trim() ?? '';
  const s = state?.trim() ?? '';
  const raw = country?.trim() ?? '';
  const code = /^[A-Za-z]{2}$/.test(raw) ? raw.toUpperCase() : countryCodeFromName(raw);
  const countryLabel =
    (code && countryNameFromCode(code, locale)) || localizedCountryName(raw, locale) || '';

  // Compared with the row's own country, so Atlanta keeps "Georgia".
  const stateIsCountry =
    !!s &&
    (key(s) === key(raw) ||
      key(s) === key(countryLabel) ||
      (!!code && countryCodeFromName(s) === code));
  if (s && !stateIsCountry && key(s) !== key(c)) return [c, s].filter(Boolean).join(', ');

  if (!c) return countryLabel;
  const names = [countryLabel, (code && countryNameFromCode(code, 'en')) || ''];
  // CLDR calls Hong Kong "Hong Kong SAR China". Do not use a general prefix
  // match: a city called Victoria must not hide "Victoria Island", for example.
  const cityIsCountry =
    names.some((n) => key(n) === key(c)) || (code === 'HK' && key(c) === 'hong kong');
  return cityIsCountry ? c : [c, countryLabel].filter(Boolean).join(', ');
}
