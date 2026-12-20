/**
 * Split a free-text venue address into street, house number and supplement.
 *
 * Used by the one-off backlog driver
 * scripts/data-quality/backfill-venue-address-parts.mjs. New venues get their
 * parts from the source instead (NormalizedItem.location.street, migration
 * 99991797638358); this is for the rows that only ever had a text line.
 *
 * CONSERVATIVE BY DESIGN. A wrong split is worse than none: the venue page
 * prefers the parts over the free text, so a bad parse replaces a correct
 * address on screen. So the parser refuses, with a reason, whenever
 *   - the country's street/number order is not known (no guessing a layout;
 *     the order comes from the address templates, see streetNumberOrder);
 *   - there is no house number (a lone "Castro District" is not a street);
 *   - any comma segment cannot be placed as the street line, a supplement, or
 *     the city / postcode / region / country the row already carries;
 *   - the text carries a postcode that disagrees with the row's postcode.
 *   - the text is not an address at all (a place name, a category label, a
 *     placeholder, or a name with no digit and no street word) — see
 *     classifyNonAddress; checked first, independent of the country;
 * Every refusal reason is counted by the driver, so the share that stays free
 * text is a measured number, not a guess.
 */

import { streetNumberOrder } from './addressFormat';

export interface ParseInput {
  address: string | null | undefined;
  /** ISO 3166-1 alpha-2 of the venue's country. */
  countryCode: string | null | undefined;
  postalCode?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  /**
   * Optional extra place names (cities, countries, regions), compared after
   * accent/case/punctuation folding. Lets a caller recognise "Turkey" or
   * "Wilton Manors" as a place even when it is not the row's own city/country.
   */
  knownPlaces?: ReadonlySet<string>;
}

export type ParseResult =
  | { ok: true; street: string; houseNumber: string; addressExtra: string | null }
  | { ok: false; reason: ParseRefusal; nonAddress?: NonAddressKind };

/**
 * Why a text is not an address at all (refusal `not_an_address`):
 *   place        – only place names: "Paris", "Berlin, Germany", "Turkey"
 *   category     – a source's category label: "Bars", "Leather & Fetish Shops"
 *   placeholder  – "None", "Various locations", "Unnamed Road", "(address on request)"
 *   no_street    – a name with no digit and no street word: "Centre Médico-Social"
 */
export type NonAddressKind = 'place' | 'category' | 'placeholder' | 'no_street';

export type ParseRefusal =
  | 'empty'
  | 'not_an_address'
  | 'no_country_rule'
  | 'unsupported_characters'
  | 'no_street_line'
  | 'no_house_number'
  | 'unplaced_segment'
  | 'postcode_conflict'
  | 'street_not_a_name';

// Which side of the street the number goes on comes from the same templates
// that print the address (streetNumberOrder in ./addressFormat), so the parser
// and the venue page cannot disagree about a country.
// Countries whose template has a street/number line but whose addresses are
// not street + house number: Japan and South Korea number blocks and lots
// ("2-14-6 Shinjuku", "Shinjuku 2-chome 16-3"), so "Shinjuku 2-chome" would be
// stored as a street. Refused whatever the template says.
const BLOCK_ADDRESS_COUNTRIES = new Set(['JP', 'KR']);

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
// Number first ("2675 N Pearl St"): a letter suffix must be attached ("11725B"),
// because a separate letter is the street's direction, not part of the number.
const HOUSE_NUMBER_FIRST = String.raw`\d{1,5}(?:[a-zA-Z](?![a-zA-Z]))?(?:\s?[-/]\s?\d{1,5}(?:[a-zA-Z](?![a-zA-Z]))?)?`;
const FR_SUFFIX = String.raw`(?:\s+(?:bis|ter|quater))?`;

// A comma segment that is a supplement rather than an address part.
const SUPPLEMENT =
  /^(?:(?:suite|ste|unit|apt|apartment|flat|floor|level|room|shop|local|piso|planta|etage|étage|stock|stiege|og|eg|ug|dg|hinterhaus|vorderhaus|seitenflügel|hof|gebäude|bau|treppe|tür|top|interior|int|bajo|entresuelo|1er|2e|2ème|rez-de-chaussée)\b|#\s?\d|\d+(?:st|nd|rd|th)\s+(?:floor|fl)\b|\d+\.?\s*(?:og|stock|etage|piso|planta)\b)/i;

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

// In the US and Canada a two-letter state/province code before the postcode is
// standard ("FL 33137", "AB T5K 0N4") even when the row stores no region.
const REGION_CODE_COUNTRIES = new Set(['US', 'CA']);
function regionCodeAllowed(input: ParseInput): boolean {
  return (
    Boolean(input.state) ||
    REGION_CODE_COUNTRIES.has((input.countryCode ?? '').trim().toUpperCase())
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
  if (regionCodeAllowed(input) && /^[a-z]{2,3}$/.test(rest)) return true;
  // The postcode alone, when the row has none stored, is still a postcode.
  if (!input.postalCode && postcodeTokens(segment).length > 0) {
    const withoutPostcode = norm(segment.replace(postcodeTokens(segment)[0], ''));
    let r = withoutPostcode;
    for (const k of known) r = r.split(k).join('');
    if (r === '' || (regionCodeAllowed(input) && /^[a-z]{2,3}$/.test(r))) return true;
  }
  return false;
}

// A house-number marker written before the number: No, No., No:, Nr., nº, n°.
const NUMBER_MARKER_TAIL = /[\s,]*(?:no|nr|n[º°o])\.?:?$/iu;
const NUMBER_MARKER_INSIDE = /(?:^|\s)(?:no|nr|n[º°o])\.?:?\s*\d/iu;
const PO_BOX = /\b(?:postfach|p\.?\s?o\.?\s?box|post\s+office\s+box|case\s+postale|apartado)\b/i;
// A bare street-type word is not a street name ("100 Avenue" names no avenue).
const BARE_STREET_TYPE =
  /^(?:street|st\.?|avenue|ave\.?|road|rd\.?|boulevard|blvd\.?|drive|dr\.?|lane|ln\.?|way|place|pl\.?|court|ct\.?|highway|hwy\.?|rue|avenida|calle|strasse|straße|str\.?|gasse|weg|platz|allee)$/i;

function looksLikeStreetName(street: string, input: ParseInput): boolean {
  if (!/\p{L}{2}/u.test(street)) return false;
  if (BARE_STREET_TYPE.test(street.trim())) return false;
  if (street.length < 3 || street.length > 120) return false;
  const s = norm(street);
  // A "street" that is just the city or the country is not a street.
  for (const v of [input.city, input.country, input.state]) if (v && norm(v) === s) return false;
  return true;
}

// Category labels a source wrote into its address field (measured 2026-12-19:
// all from spartacus). Exact match after folding; anything else still falls to
// the generic `no_street` test, so this list only labels, it does not decide.
const CATEGORY_LABELS = new Set(
  [
    'Bars',
    'Restaurants',
    'Danceclubs',
    'Cafes',
    'Fashion Shops',
    'Leather & Fetish Shops',
    'Sex Shops/Blue Movies',
    "Men's Clubs",
    'Lifestyle Shops',
    'Book Shops',
  ].map(norm),
);

const PLACEHOLDER =
  /^(?:none|null|n\/?a|tba|tbd|unknown|various locations?|multiple locations|unnamed road|online|virtual|see website)$|\baddress on request\b/i;

// Words (and German/Dutch/Nordic compound endings) that mark a street. A text
// carrying one is treated as an address WITHOUT a number (`no_house_number`),
// never as `not_an_address`: erring that way only leaves it unsplit.
const STREET_WORD =
  /\b(?:street|st|road|rd|avenue|ave|av|avda|avenida|avinguda|boulevard|blvd|bd|bvd|lane|ln|drive|dr|way|place|pl|square|sq|plaza|placa|praca|court|ct|terrace|highway|hwy|parkway|pkwy|row|alley|close|crescent|circle|quay|wharf|calle|carrer|rua|rue|route|chemin|impasse|allee|quai|cours|passage|strasse|str|gasse|weg|platz|damm|ring|ufer|chaussee|steig|markt|via|viale|piazza|corso|largo|vicolo|laan|straat|gracht|plein|kade|singel|dijk|ulica|ul|utca|ter|cesta|gade|vej|vagen|veien|gata|gatan|gate|katu|soi|jalan|jl|triq|sokak|sokagi|sk|cadde|caddesi|cd|plac|pc|dori|ulitsa|prospekt|nabrezhnaya|streets|walk|mews|glorieta|ronda|rambla|paseo|passeig|travessa|travesia|calzada|carretera|camino|cami|kalea|rynek|cad|sok|bulevar|bulvar|odos|odou|digue|terreiro|largo|esplanade|promenade|freeway|frwy|fwy|expressway|autopista|thanon|od)\b|\bc\/\.?\s/;
const STREET_SUFFIX =
  /\p{L}(?:strasse|gasse|weg|platz|damm|ufer|allee|chaussee|steig|markt|straat|gracht|plein|kade|laan|singel|dijk|gatan|gata|gade|vej|vagen|veien|katu|-dori|sokagi|caddesi|quai|kalea)\b/u;

function fold(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .toLowerCase();
}

/**
 * Is this text not an address at all? Only digit-free Latin-script text is ever
 * classified: a digit may be a house number, and non-Latin text cannot be judged
 * by these word lists, so both return null and go through the normal parse.
 */
export function classifyNonAddress(input: ParseInput): NonAddressKind | null {
  const raw = input.address ?? '';
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text || /\d/.test(text)) return null;
  // Links and markup keep their own refusal (`unsupported_characters`).
  if (/[@<>{}|\\\uFFFD]|https?:/i.test(text)) return null;
  // Non-Latin letters vanish under norm(), so "Almaty / ул. Курмангазы" would
  // read as just its Latin place names. Leave such text to the normal parse.
  if (/(?!\p{Script=Latin})\p{L}/u.test(text)) return null;
  // "s/n" (sin número) is a house-number stand-in: an address without a number.
  // Same for Dutch "z/n" (zonder nummer) and ex-Yugoslav "bb" (bez broja).
  if (/\b(?:s\/n|z\/n|bb)\b/i.test(text)) return null;
  if (PLACEHOLDER.test(text)) return 'placeholder';
  if (CATEGORY_LABELS.has(norm(text))) return 'category';
  const segments = raw
    .split(/,|\n|\s+[-/]\s+/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (
    segments.length > 0 &&
    segments.every((seg) => isKnownTail(seg, input) || Boolean(input.knownPlaces?.has(norm(seg))))
  )
    return 'place';
  const folded = fold(text);
  if (!STREET_WORD.test(folded) && !STREET_SUFFIX.test(folded)) return 'no_street';
  return null;
}

export function parseAddress(input: ParseInput): ParseResult {
  // A line break separates address lines just like a comma does:
  // "2015 San Pedro Ave\nSan Antonio, TX 78212" is two segments, not one street.
  const text = (input.address ?? '')
    .replace(/\s*[\r\n]+\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return { ok: false, reason: 'empty' };

  const nonAddress = classifyNonAddress(input);
  if (nonAddress) return { ok: false, reason: 'not_an_address', nonAddress };

  const cc = (input.countryCode ?? '').trim().toUpperCase();
  const order = BLOCK_ADDRESS_COUNTRIES.has(cc) ? null : streetNumberOrder(cc);
  const numberLast = order === 'number_last';
  const numberFirst = order === 'number_first';
  if (!numberLast && !numberFirst) return { ok: false, reason: 'no_country_rule' };

  if (/[@<>{}|\\\uFFFD]|https?:/i.test(text))
    return { ok: false, reason: 'unsupported_characters' };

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

  // A trailing note is a supplement, not part of the street name:
  // "York St (at Bremner Blvd)", "Sunset Blvd. at Laherty".
  const paren = streetLine.match(/\s*\(([^()]*)\)\s*$/);
  if (paren && paren.index && paren.index > 0) {
    extras.unshift(paren[1].trim());
    streetLine = streetLine.slice(0, paren.index).trim();
  }
  if (numberFirst) {
    const at = streetLine.match(/\s+(at\s+\S.*)$/i);
    if (at && at.index) {
      extras.unshift(at[1].trim());
      streetLine = streetLine.slice(0, at.index).trim();
    }
  }
  // A post-office box has no street at all.
  if (PO_BOX.test(streetLine)) return { ok: false, reason: 'street_not_a_name' };

  const inline = streetLine.match(INLINE_SUPPLEMENT);
  if (inline && numberFirst) {
    extras.push(inline[1]);
    streetLine = streetLine.slice(0, inline.index).trim();
  }

  let street: string | null = null;
  let houseNumber: string | null = null;
  if (numberFirst) {
    const m = streetLine.match(new RegExp(`^(${HOUSE_NUMBER_FIRST}${FR_SUFFIX})\\s+(.+)$`, 'i'));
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

  // "Kore Şehitleri Cad. No 29", "Bulevardul ... nr 8": the number marker
  // belongs to the number, not to the street name.
  street = street
    .replace(/[\s,]+$/, '')
    .replace(NUMBER_MARKER_TAIL, '')
    .trim();
  if (!street) return { ok: false, reason: 'street_not_a_name' };
  // The street must not carry a number of its own: a second "No. 6" means the
  // last number is a floor or a door, and a leading number in a number-last
  // country ("67 Bulevardul 21 Decembrie 1989") means the layout is not the
  // country's. "1/F" is a Hong Kong/Indian floor, "corner" a crossing, a
  // bracket left inside the street a second street, and Turkish "Mah." a
  // neighbourhood rather than a street.
  if (
    NUMBER_MARKER_INSIDE.test(street) ||
    /\b\d+\/F\b/i.test(street) ||
    /\bcorner\b/i.test(street) ||
    /[()]/.test(street) ||
    /(?:^|\s)mah(?:alle(?:si)?)?\.?(?:\s|$)/iu.test(street) ||
    (numberLast && /^\d/.test(street))
  )
    return { ok: false, reason: 'street_not_a_name' };
  if (!looksLikeStreetName(street, input)) return { ok: false, reason: 'street_not_a_name' };

  return {
    ok: true,
    street,
    houseNumber: houseNumber.replace(/\s+/g, ' ').trim(),
    addressExtra: extras.length > 0 ? extras.join(', ') : null,
  };
}
