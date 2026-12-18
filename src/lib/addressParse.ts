/**
 * Split a free-text venue address into street, house number and supplement.
 *
 * Used by the one-off backlog driver
 * scripts/data-quality/backfill-venue-address-parts.mjs. New venues get their
 * parts from the source instead (NormalizedItem.location.street, migration
 * 99991797627818); this is for the rows that only ever had a text line.
 *
 * CONSERVATIVE BY DESIGN. A wrong split is worse than none: the venue page
 * prefers the parts over the free text, so a bad parse replaces a correct
 * address on screen. So the parser refuses, with a reason, whenever
 *   - the country's street/number order is not known (no guessing a layout);
 *   - there is no house number (a lone "Castro District" is not a street);
 *   - any comma segment cannot be placed as the street line, a supplement, or
 *     the city / postcode / region / country the row already carries;
 *   - the text carries a postcode that disagrees with the row's postcode.
 * Every refusal reason is counted by the driver, so the share that stays free
 * text is a measured number, not a guess.
 */

export interface ParseInput {
  address: string | null | undefined;
  /** ISO 3166-1 alpha-2 of the venue's country. */
  countryCode: string | null | undefined;
  postalCode?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
}

export type ParseResult =
  | { ok: true; street: string; houseNumber: string; addressExtra: string | null }
  | { ok: false; reason: ParseRefusal };

export type ParseRefusal =
  | 'empty'
  | 'no_country_rule'
  | 'unsupported_characters'
  | 'no_street_line'
  | 'no_house_number'
  | 'unplaced_segment'
  | 'postcode_conflict'
  | 'street_not_a_name';

// Street before number: "Konradstrasse 1", "Calle de Pelayo, 18", "Rua Augusta 274".
const NUMBER_LAST = new Set([
  'AR',
  'AT',
  'BA',
  'BE',
  'BG',
  'BO',
  'BR',
  'CH',
  'CL',
  'CO',
  'CR',
  'CZ',
  'DE',
  'DK',
  'EC',
  'EE',
  'ES',
  'FI',
  'GR',
  'GT',
  'HR',
  'HU',
  'IS',
  'IT',
  'LI',
  'LT',
  'LV',
  'ME',
  'MK',
  'MX',
  'NL',
  'NO',
  'PA',
  'PE',
  'PL',
  'PT',
  'PY',
  'RS',
  'SE',
  'SI',
  'SK',
  'SM',
  'UY',
  'VE',
]);
// Number before street: "1410 14th St NW", "12 rue des Archives", "52 Old Compton Street".
const NUMBER_FIRST = new Set([
  'AU',
  'CA',
  'FR',
  'GB',
  'IE',
  'IL',
  'LU',
  'MC',
  'MT',
  'NZ',
  'PH',
  'SG',
  'US',
  'ZA',
]);
// Countries whose number goes after the street but with a comma: Spain, Italy,
// Latin America write "Calle de Pelayo, 18" as often as "Calle de Pelayo 18".
const COMMA_NUMBER = new Set([
  'AR',
  'BO',
  'CL',
  'CO',
  'CR',
  'EC',
  'ES',
  'GT',
  'IT',
  'MX',
  'PA',
  'PE',
  'PY',
  'UY',
  'VE',
  'PT',
  'BR',
]);

const HOUSE_NUMBER = String.raw`\d{1,5}(?:\s?[a-zA-Z](?![a-zA-Z]))?(?:\s?[-/]\s?\d{1,5}(?:\s?[a-zA-Z](?![a-zA-Z]))?)?`;
const FR_SUFFIX = String.raw`(?:\s+(?:bis|ter|quater))?`;

// A comma segment that is a supplement rather than an address part.
const SUPPLEMENT =
  /^(?:(?:suite|ste|unit|apt|apartment|flat|floor|fl|level|room|shop|local|piso|planta|etage|étage|stock|stiege|og|eg|ug|dg|hinterhaus|vorderhaus|seitenflügel|hof|gebäude|bau|treppe|tür|top|interior|int|bajo|entresuelo|1er|2e|2ème|rez-de-chaussée)\b|#\s?\d|\d+(?:st|nd|rd|th)\s+(?:floor|fl)\b|\d+\.?\s*(?:og|stock|etage|piso|planta)\b)/i;

// US-style inline supplement at the end of the street line: "... St Suite 4".
const INLINE_SUPPLEMENT = /\s+((?:suite|ste\.?|unit|apt\.?|#)\s*[\w-]+)$/i;

function norm(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function postcodeTokens(s: string): string[] {
  return (
    s.match(
      /\b(?:\d{4,6}|\d{3}\s?\d{2}|[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}|[A-Z]\d[A-Z]\s?\d[A-Z]\d)\b/gi,
    ) ?? []
  );
}

/** Is this segment something the row already says (city, postcode, region, country)? */
function isKnownTail(segment: string, input: ParseInput): boolean {
  const seg = norm(segment);
  if (!seg) return true;
  const known = [input.city, input.state, input.country, input.postalCode, input.countryCode]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map(norm)
    .filter(Boolean);
  // A tail segment may combine them: "8005 Zürich", "Washington, DC 20005" -> "dc20005".
  let rest = seg;
  for (const k of known.sort((a, b) => b.length - a.length)) rest = rest.split(k).join('');
  // US/CA/AU state codes ("DC", "NY", "NSW") are not stored as such; allow a
  // two-or-three letter remainder only when the row has a region at all.
  if (rest === '') return true;
  if (input.state && /^[a-z]{2,3}$/.test(rest)) return true;
  // The postcode alone, when the row has none stored, is still a postcode.
  if (!input.postalCode && postcodeTokens(segment).length > 0) {
    const withoutPostcode = norm(segment.replace(postcodeTokens(segment)[0], ''));
    let r = withoutPostcode;
    for (const k of known) r = r.split(k).join('');
    if (r === '' || (input.state && /^[a-z]{2,3}$/.test(r))) return true;
  }
  return false;
}

function looksLikeStreetName(street: string, input: ParseInput): boolean {
  if (!/\p{L}{2}/u.test(street)) return false;
  if (street.length < 3 || street.length > 120) return false;
  const s = norm(street);
  // A "street" that is just the city or the country is not a street.
  for (const v of [input.city, input.country, input.state]) if (v && norm(v) === s) return false;
  return true;
}

export function parseAddress(input: ParseInput): ParseResult {
  const text = (input.address ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, reason: 'empty' };

  const cc = (input.countryCode ?? '').trim().toUpperCase();
  const numberLast = NUMBER_LAST.has(cc);
  const numberFirst = NUMBER_FIRST.has(cc);
  if (!numberLast && !numberFirst) return { ok: false, reason: 'no_country_rule' };

  if (/[@<>{}|\\]|https?:/i.test(text)) return { ok: false, reason: 'unsupported_characters' };

  // A postcode in the text that is not the row's postcode means the text and
  // the row describe different places (or one of them is wrong).
  if (input.postalCode) {
    const stored = norm(input.postalCode);
    const found = postcodeTokens(text).map(norm);
    if (found.length > 0 && !found.includes(stored) && /\d/.test(stored)) {
      // Only digits-and-letters tokens of the same shape count as conflicts.
      const sameShape = found.filter((f) => f.length === stored.length);
      if (sameShape.length > 0 && !sameShape.includes(stored))
        return { ok: false, reason: 'postcode_conflict' };
    }
  }

  let segments = text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  // "Calle de Pelayo, 18, 28004 Madrid": join a bare number back onto its street.
  if (COMMA_NUMBER.has(cc)) {
    const joined: string[] = [];
    for (const seg of segments) {
      if (
        joined.length > 0 &&
        new RegExp(`^(?:${HOUSE_NUMBER}|s/n)$`, 'i').test(seg) &&
        !/\d/.test(joined[joined.length - 1])
      ) {
        joined[joined.length - 1] = `${joined[joined.length - 1]} ${seg}`;
      } else joined.push(seg);
    }
    segments = joined;
  }

  const extras: string[] = [];
  let streetLine: string | null = null;
  for (const seg of segments) {
    if (streetLine === null) {
      if (SUPPLEMENT.test(seg)) {
        extras.push(seg);
        continue;
      }
      streetLine = seg;
      continue;
    }
    if (SUPPLEMENT.test(seg)) {
      extras.push(seg);
      continue;
    }
    if (isKnownTail(seg, input)) continue;
    return { ok: false, reason: 'unplaced_segment' };
  }
  if (!streetLine) return { ok: false, reason: 'no_street_line' };

  const inline = streetLine.match(INLINE_SUPPLEMENT);
  if (inline && numberFirst) {
    extras.push(inline[1]);
    streetLine = streetLine.slice(0, inline.index).trim();
  }

  let street: string | null = null;
  let houseNumber: string | null = null;
  if (numberFirst) {
    const m = streetLine.match(new RegExp(`^(${HOUSE_NUMBER}${FR_SUFFIX})\\s+(.+)$`, 'i'));
    if (m) {
      houseNumber = m[1];
      street = m[2];
    }
  } else {
    const m = streetLine.match(new RegExp(`^(.+?)\\s+(${HOUSE_NUMBER}|s/n)$`, 'i'));
    if (m) {
      street = m[1];
      houseNumber = m[2];
    }
  }
  if (!street || !houseNumber) return { ok: false, reason: 'no_house_number' };

  street = street.replace(/[\s,]+$/, '').trim();
  if (!looksLikeStreetName(street, input)) return { ok: false, reason: 'street_not_a_name' };

  return {
    ok: true,
    street,
    houseNumber: houseNumber.replace(/\s+/g, ' ').trim(),
    addressExtra: extras.length > 0 ? extras.join(', ') : null,
  };
}
