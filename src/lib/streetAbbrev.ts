/**
 * Expand abbreviated street-type words in venues.street, per country, so the
 * site shows one spelling ("Oranienburger Strasse", "13th Street") instead of
 * whatever each source delivered ("Oranienburger Str.", "13th St").
 *
 * UNAMBIGUOUS CASES ONLY. A rule may expand a token only where the token can
 * mean nothing else in that position:
 *   - DE/AT/CH/LI: "str." / "Str." is always the street-type word, and it is
 *     written "Strasse" in all four countries (decided 2026-12-22: one
 *     spelling on the whole site, the Swiss one). An already written-out
 *     "Straße" / "straße" becomes "Strasse" / "strasse" as well, also inside
 *     a compound ("Straßenbahnweg"). Only that word changes: "Große Freiheit"
 *     keeps its ß.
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

/** "Straße" / "straße" anywhere in the street, as a word or inside a compound. */
const ESZETT_STRASSE = /([Ss])traße/g;

/**
 * German-language street type: expand "Str." in its three positions, then
 * write every "Straße" as "Strasse". The rule name says what fired:
 * `de:str:<position>` for an expansion, `de:ss` for the spelling alone.
 */
const germanStrasse: Rule = (street) => {
  let out = street;
  let rule: string | null = null;
  // Glued: "Hauptstr." / "Hauptstr" -> "Hauptstrasse". Needs a letter before.
  let m = out.match(/^(.*\p{L})str\.?$/u);
  if (m && !/\s$/.test(m[1])) {
    out = `${m[1]}strasse`;
    rule = 'de:str:glued';
  } else if ((m = out.match(/^(.*\S)([\s-])Str\.?$/u))) {
    // Separate or hyphenated last word: "Berliner Str." / "Karl-Marx-Str."
    out = `${m[1]}${m[2]}Strasse`;
    rule = 'de:str:word';
  } else if ((m = out.match(/^Str\.\s+(\S.*)$/u))) {
    // Leading: "Str. des 17. Juni" -> "Strasse des 17. Juni". Needs the period.
    out = `Strasse ${m[1]}`;
    rule = 'de:str:leading';
  }
  const ss = out.replace(ESZETT_STRASSE, '$1trasse');
  if (ss !== out) {
    out = ss;
    rule = rule ? `${rule}+ss` : 'de:ss';
  }
  return rule ? { street: out, rule } : null;
};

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
  DE: [germanStrasse],
  AT: [germanStrasse],
  CH: [germanStrasse],
  LI: [germanStrasse],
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
