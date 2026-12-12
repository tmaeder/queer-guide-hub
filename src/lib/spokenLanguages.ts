import { SPOKEN_LANGUAGES } from '@/lib/searchVibes';

/**
 * Every ISO 639-1 code. `profiles.languages` stores these codes; the names
 * come from `Intl.DisplayNames` in the reader's UI language, so nothing here
 * needs translating.
 */
export const ISO_639_1_CODES = [
  'aa',
  'ab',
  'ae',
  'af',
  'ak',
  'am',
  'an',
  'ar',
  'as',
  'av',
  'ay',
  'az',
  'ba',
  'be',
  'bg',
  'bi',
  'bm',
  'bn',
  'bo',
  'br',
  'bs',
  'ca',
  'ce',
  'ch',
  'co',
  'cr',
  'cs',
  'cu',
  'cv',
  'cy',
  'da',
  'de',
  'dv',
  'dz',
  'ee',
  'el',
  'en',
  'eo',
  'es',
  'et',
  'eu',
  'fa',
  'ff',
  'fi',
  'fj',
  'fo',
  'fr',
  'fy',
  'ga',
  'gd',
  'gl',
  'gn',
  'gu',
  'gv',
  'ha',
  'he',
  'hi',
  'ho',
  'hr',
  'ht',
  'hu',
  'hy',
  'hz',
  'ia',
  'id',
  'ie',
  'ig',
  'ii',
  'ik',
  'io',
  'is',
  'it',
  'iu',
  'ja',
  'jv',
  'ka',
  'kg',
  'ki',
  'kj',
  'kk',
  'kl',
  'km',
  'kn',
  'ko',
  'kr',
  'ks',
  'ku',
  'kv',
  'kw',
  'ky',
  'la',
  'lb',
  'lg',
  'li',
  'ln',
  'lo',
  'lt',
  'lu',
  'lv',
  'mg',
  'mh',
  'mi',
  'mk',
  'ml',
  'mn',
  'mr',
  'ms',
  'mt',
  'my',
  'na',
  'nb',
  'nd',
  'ne',
  'ng',
  'nl',
  'nn',
  'no',
  'nr',
  'nv',
  'ny',
  'oc',
  'oj',
  'om',
  'or',
  'os',
  'pa',
  'pi',
  'pl',
  'ps',
  'pt',
  'qu',
  'rm',
  'rn',
  'ro',
  'ru',
  'rw',
  'sa',
  'sc',
  'sd',
  'se',
  'sg',
  'si',
  'sk',
  'sl',
  'sm',
  'sn',
  'so',
  'sq',
  'sr',
  'ss',
  'st',
  'su',
  'sv',
  'sw',
  'ta',
  'te',
  'tg',
  'th',
  'ti',
  'tk',
  'tl',
  'tn',
  'to',
  'tr',
  'ts',
  'tt',
  'tw',
  'ty',
  'ug',
  'uk',
  'ur',
  'uz',
  've',
  'vi',
  'vo',
  'wa',
  'wo',
  'xh',
  'yi',
  'yo',
  'za',
  'zh',
  'zu',
] as const;

const KNOWN = new Set<string>(ISO_639_1_CODES);

/** Sign languages have no ISO 639-1 code, so they are offered as these keys. */
export const SIGN_LANGUAGE_CODES = ['ase', 'bfi', 'gsg', 'fsl', 'ssp', 'isg', 'sgn'] as const;
const SIGN_LABELS: Record<string, string> = {
  ase: 'American Sign Language (ASL)',
  bfi: 'British Sign Language (BSL)',
  gsg: 'Deutsche Gebärdensprache (DGS)',
  fsl: 'Langue des signes française (LSF)',
  ssp: 'Lengua de signos española (LSE)',
  isg: 'Irish Sign Language (ISL)',
  sgn: 'Other sign language',
};

/** Max languages a member can list. Search reads at most 8 of them. */
export const MAX_SPOKEN_LANGUAGES = 12;

/** The suggestions shown first: the languages most members pick. */
export const COMMON_LANGUAGE_CODES = SPOKEN_LANGUAGES.map((l) => l.code);

export function isKnownLanguageCode(code: string): boolean {
  return KNOWN.has(code) || code in SIGN_LABELS;
}

const displayNamesCache = new Map<string, Intl.DisplayNames | null>();
function displayNames(locale: string): Intl.DisplayNames | null {
  if (!displayNamesCache.has(locale)) {
    let dn: Intl.DisplayNames | null;
    try {
      dn = new Intl.DisplayNames([locale, 'en'], { type: 'language', fallback: 'none' });
    } catch {
      dn = null;
    }
    displayNamesCache.set(locale, dn);
  }
  return displayNamesCache.get(locale) ?? null;
}

/**
 * The name of a language in `locale` (the reader's UI language). Falls back to
 * English, then to the code itself, so an unknown code never renders blank.
 */
export function languageName(code: string, locale = 'en'): string {
  if (code in SIGN_LABELS) return SIGN_LABELS[code];
  const name = displayNames(locale)?.of(code) ?? displayNames('en')?.of(code);
  if (!name) return code;
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
}

/** A language's name in itself ("Deutsch", "日本語"), or null when Intl lacks it. */
export function languageEndonym(code: string): string | null {
  if (code in SIGN_LABELS) return null;
  const name = displayNames(code)?.of(code);
  if (!name || name === code) return null;
  return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
}

export interface LanguageOption {
  code: string;
  label: string;
  endonym: string | null;
}

/** All options, sorted by their name in `locale`. */
export function languageOptions(locale = 'en'): LanguageOption[] {
  const codes = [...ISO_639_1_CODES, ...SIGN_LANGUAGE_CODES];
  return codes
    .map((code) => {
      const label = languageName(code, locale);
      const endonym = languageEndonym(code);
      return { code, label, endonym: endonym && endonym !== label ? endonym : null };
    })
    .sort((a, b) => a.label.localeCompare(b.label, locale));
}

/** Keep only known codes, without duplicates, in the order given. */
export function cleanLanguageCodes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const v of value) {
    if (typeof v !== 'string') continue;
    const code = v.trim().toLowerCase();
    if (isKnownLanguageCode(code) && !out.includes(code)) out.push(code);
  }
  return out;
}

export interface SpokenLanguageEntry {
  code: string;
  /** The viewer speaks this language too. */
  shared: boolean;
}

/**
 * A member's languages as the viewer should read them: languages the viewer
 * also speaks come first, the rest keep the member's own order. Both lists go
 * through cleanLanguageCodes, so unknown codes and duplicates drop out.
 */
export function orderBySharedLanguages(theirs: unknown, mine: unknown): SpokenLanguageEntry[] {
  const viewer = new Set(cleanLanguageCodes(mine));
  const entries = cleanLanguageCodes(theirs).map((code) => ({ code, shared: viewer.has(code) }));
  return [...entries.filter((e) => e.shared), ...entries.filter((e) => !e.shared)];
}
