import { SUPPORTED_LOCALES } from '@/i18n/languages';

/** Localize recognized country names without changing stored nationality data. */
const regionLookups = new Map<string, Map<string, string>>();
const displays = new Map<string, Intl.DisplayNames>();

/** Reverse CLDR lookup (lower-case country name to ISO code), built once per locale. */
function regionLookup(locale: string): Map<string, string> {
  let lookup = regionLookups.get(locale);
  if (!lookup) {
    const names = new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' });
    lookup = new Map();
    for (let a = 65; a <= 90; a++) {
      for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b);
        const label = names.of(code);
        if (label && label !== code) lookup.set(label.toLowerCase(), code);
      }
    }
    // CLDR says "Czechia"; our data also uses the older English name.
    if (locale === 'en') lookup.set('czech republic', 'CZ');
    regionLookups.set(locale, lookup);
  }
  return lookup;
}

/** ISO code for a country name written in any UI language ("Schweiz", "Suisse"). */
export function countryCodeFromName(name: string | undefined): string | undefined {
  const key = name?.trim().toLowerCase();
  if (!key) return undefined;
  try {
    for (const locale of ['en', ...SUPPORTED_LOCALES]) {
      const code = regionLookup(locale).get(key);
      if (code) return code;
    }
  } catch {
    // Intl.DisplayNames missing: treat the name as unrecognized.
  }
  return undefined;
}

/** Country name in the reader's language, or undefined when Intl has none. */
export function countryNameFromCode(code: string, locale: string): string | undefined {
  try {
    const language = locale.replaceAll('_', '-');
    let display = displays.get(language);
    if (!display) {
      display = new Intl.DisplayNames([language], { type: 'region', fallback: 'none' });
      displays.set(language, display);
    }
    return display.of(code) || undefined;
  } catch {
    return undefined;
  }
}

export function localizedCountryName(name: string | undefined, locale: string): string | undefined {
  if (!name) return name;
  try {
    // Unknown/historical names stay intact.
    const code = regionLookup('en').get(name.trim().toLowerCase());
    return (code && countryNameFromCode(code, locale)) || name;
  } catch {
    return name;
  }
}
