/**
 * Expand abbreviated street-type words in venues.street, per country, so the
 * site shows one spelling ("Oranienburger Straße", "13th Street") instead of
 * whatever each source delivered ("Oranienburger Str.", "13th St").
 *
 * UNAMBIGUOUS CASES ONLY. A rule may expand a token only where the token can
 * mean nothing else in that position:
 *   - DE/AT/CH/LI: "str." / "Str." is always Straße/Strasse. CH and LI write
 *     "Strasse" (no ß), DE and AT write "Straße". The spelling of an already
 *     written-out word is NOT touched: "Oberlohnstrasse" in DE may be a Swiss
 *     spelling or a typing habit, and changing it is a correction, not an
 *     expansion.
 *   - US/CA: only the LAST street-type word, optionally followed by a
 *     directional (N, SW, …). "St" at the start is "Saint" ("St Laurent
 *     Blvd"), so a leading or middle "St" is never expanded. All-caps streets
 *     ("MAIN ST") are left alone: expanding them gives "MAIN Street".
 * Everything else returns null and the street stays as delivered.
 *
 * Used by scripts/data-quality/normalize-street-abbreviations.mjs (dry run
 * by default). Plan: docs/plans/2026-12-17-address-normalization.md §13.
 */

export interface StreetAbbrevResult {
  street: string;
  /** Which rule fired, for the report and the provenance stamp. */
  rule: string;
}

type Rule = (street: string) => StreetAbbrevResult | null;

/** German-language "Str." in its three positions. `word` is Straße or Strasse. */
function germanStr(word: string, rulePrefix: string): Rule {
  const lower = word.toLowerCase();
  return (street) => {
    // Glued: "Hauptstr." / "Hauptstr" -> "Hauptstraße". Needs a letter before.
    let m = street.match(/^(.*\p{L})str\.?$/u);
    if (m && !/\s$/.test(m[1])) return { street: `${m[1]}${lower}`, rule: `${rulePrefix}:glued` };
    // Separate or hyphenated last word: "Berliner Str." / "Karl-Marx-Str."
    m = street.match(/^(.*\S)([\s-])Str\.?$/u);
    if (m) return { street: `${m[1]}${m[2]}${word}`, rule: `${rulePrefix}:word` };
    // Leading: "Str. des 17. Juni" -> "Straße des 17. Juni". Needs the period.
    m = street.match(/^Str\.\s+(\S.*)$/u);
    if (m) return { street: `${word} ${m[1]}`, rule: `${rulePrefix}:leading` };
    return null;
  };
}

const EN_TYPES: Record<string, string> = {
  St: 'Street',
  Ave: 'Avenue',
  Av: 'Avenue',
  Blvd: 'Boulevard',
  Rd: 'Road',
  Dr: 'Drive',
  Ln: 'Lane',
  Pl: 'Place',
  Ct: 'Court',
  Hwy: 'Highway',
  Pkwy: 'Parkway',
  Pky: 'Parkway',
  Sq: 'Square',
  Ter: 'Terrace',
  Cir: 'Circle',
  Trl: 'Trail',
};
const DIRECTIONALS = new Set(['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW']);

const englishTrailingType: Rule = (street) => {
  if (!/[a-z]/.test(street)) return null; // all caps or no letters: leave alone
  const tokens = street.split(' ');
  let i = tokens.length - 1;
  if (i >= 1 && DIRECTIONALS.has(tokens[i].replace(/\.$/, ''))) i--;
  if (i < 1) return null; // the type word needs a name before it
  const bare = tokens[i].replace(/\.$/, '');
  const full = EN_TYPES[bare];
  if (!full) return null;
  const out = [...tokens];
  out[i] = full;
  return { street: out.join(' '), rule: `en:${bare.toLowerCase()}` };
};

const RULES: Record<string, Rule[]> = {
  DE: [germanStr('Straße', 'de:str')],
  AT: [germanStr('Straße', 'de:str')],
  CH: [germanStr('Strasse', 'ch:str')],
  LI: [germanStr('Strasse', 'ch:str')],
  US: [englishTrailingType],
  CA: [englishTrailingType],
};

/** Countries that have rules. The driver reports the rest as "no rule". */
export const STREET_ABBREV_COUNTRIES: readonly string[] = Object.keys(RULES);

/**
 * Expand the street's abbreviation for its country, or null when nothing
 * applies (unknown country, no abbreviation, or an ambiguous position).
 */
export function expandStreetAbbreviation(
  street: string | null | undefined,
  countryCode: string | null | undefined,
): StreetAbbrevResult | null {
  const s = street?.replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const rules = RULES[(countryCode ?? '').toUpperCase()];
  if (!rules) return null;
  for (const rule of rules) {
    const r = rule(s);
    if (r && r.street !== s) return r;
  }
  return null;
}
