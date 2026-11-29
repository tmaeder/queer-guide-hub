// City name → external-lookup query candidates.
//
// Why this exists: 43% of `cities` rows came from bulk imports
// (data_source='personality-birth-place', nominatim geocodes) that stored a
// qualified, often German-localized label rather than a toponym —
// "Kapstadt, Südafrika", "El Cajon, Kalifornien, USA", "Arles,
// Provence-Alpes-Côte-d'Azur". Those strings 404 the Wikipedia REST title
// endpoint and return zero wbsearchentities hits, so city-factual-backfill
// filled nothing for 36 days while re-visiting the same ~545 rows.
//
// The fix is only comma-stripping. Verified against the live API:
//   wbsearchentities?search=Kapstadt,+Südafrika&language=en -> []
//   wbsearchentities?search=Kapstadt&language=en            -> Q5465 "Cape Town",
//                                        "city in the Western Cape, South Africa"
// `language=en` already resolves German exonyms and returns English
// descriptions, so the caller's existing place-type + country matcher works
// unchanged. No translation layer is needed — and `cities.name_en` is filled on
// 7 of 5,113 rows, so preferring it would be a no-op.
//
// Pure, no I/O. Unit-tested in city-name-normalize.test.ts.

import { COUNTRY_ALIASES } from './geo-normalize.ts'

export type SuspectReason = 'numeric' | 'placeholder' | 'too_short' | 'country_or_region_only'

export interface CityNameCandidates {
  /** Ordered lookup attempts, most-specific first, deduped, never empty. */
  queries: string[]
  /** The bare toponym with region/country qualifiers removed. */
  base: string
  /** True when the row does not look like a city at all. Advisory only. */
  suspect: boolean
  suspectReason?: SuspectReason
}

export interface CityNameOptions {
  /** English country name from countries.name — used to disambiguate. */
  country?: string | null
  /** Lowercased names of known countries + regions, for the suspect check. */
  knownPlaceNames?: Set<string>
}

const SEGMENT_SPLIT = /\s*(?:,|\s[-–—]\s)\s*/
const PLACEHOLDER_RE = /^[\s—–-]*n\s*\/?\s*a[\s.]*$/i
const DASHES_ONLY_RE = /^[\s—–-]+$/
const LEADING_NUMBER_RE = /^\d/
const TRAILING_PAREN_RE = /\s*\([^()]*\)\s*$/

/** Trim, collapse internal whitespace, NFC-normalize, drop a trailing parenthetical. */
function tidy(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(TRAILING_PAREN_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function isKnownPlaceName(candidate: string, known?: Set<string>): boolean {
  const key = candidate.toLowerCase()
  if (known?.has(key)) return true
  // COUNTRY_ALIASES keys are lowercase local names / ISO-2 / demonyms.
  // A city row literally named "Indonesien" or "Baskenland" is not a city.
  return Object.prototype.hasOwnProperty.call(COUNTRY_ALIASES, key)
}

export function cityNameCandidates(
  name: string | null | undefined,
  opts: CityNameOptions = {},
): CityNameCandidates {
  const original = tidy(name ?? '')
  const segments = original.split(SEGMENT_SPLIT).map(s => s.trim()).filter(Boolean)
  const base = segments[0] ?? ''

  const queries: string[] = []
  const push = (q: string) => {
    const v = q.trim()
    if (v && !queries.includes(v)) queries.push(v)
  }
  const country = opts.country?.trim()
  // BARE NAME FIRST. wbsearchentities matches labels, so a country-qualified
  // string like "Buenos Aires, Argentina" scores an obscure exact-label town
  // (Q1537768, "City in Argentina") above the capital (Q1486) — and because that
  // town's description also contains "Argentina" it satisfied the country check
  // and won outright. The bare query returns the prominent entity, and the
  // caller's country-vs-description match is what disambiguates. Verified:
  //   "Buenos Aires, Argentina" -> [Q1537768]
  //   "Buenos Aires"            -> [Q44754(province), Q1486(capital), ...]
  // The qualified form is kept as a later fallback for names too generic to
  // resolve alone.
  push(base)
  if (base && country) push(`${base}, ${country}`)
  push(original)

  let suspectReason: SuspectReason | undefined
  if (!original || PLACEHOLDER_RE.test(original) || DASHES_ONLY_RE.test(original)) {
    suspectReason = 'placeholder'
  } else if (LEADING_NUMBER_RE.test(base)) {
    suspectReason = 'numeric'
  } else if (base.length < 2) {
    suspectReason = 'too_short'
  } else if (isKnownPlaceName(base, opts.knownPlaceNames)) {
    suspectReason = 'country_or_region_only'
  }

  return { queries, base, suspect: suspectReason !== undefined, suspectReason }
}

// ============================================================
// District-qualified city names → `cities` lookup candidates.
//
// A different problem from the one above, and a different splitter. The
// function above strips COMMA qualifiers for an external label search;
// `SEGMENT_SPLIT` deliberately requires whitespace around a dash, so
// "Basel-Stadt" passes through it untouched. What scraped venue rows carry is
// the compound form with no comma and no spaces: measured over the 27
// `W_NO_COUNTRY` rows in the governance queue on 2026-10-04, NOT ONE of the 27
// city strings matched `cities` by exact lowercase name — so an "exactly one
// match" test over this cohort proves nothing, and the country could not be
// resolved for any of them.
//
// Four of the 24 distinct names are recoverable by taking the head of the
// compound, and all four are correct:
//   Basel-Stadt         -> Basel     -> CH   (a canton, not a city)
//   Zürich-Altstetten   -> Zürich    -> CH
//   Lörrach-Stetten     -> Lörrach   -> DE
//   Stuttgart Feuerbach -> Stuttgart -> DE
//
// THE SPLIT IS NOT SYMMETRIC BETWEEN HYPHEN AND SPACE, and that asymmetry is
// measured rather than stylistic. Splitting on space turns "Bad Säckingen" into
// "Bad", which is a real German town lost to a naive rule; the guarded-prefix
// list below is what refuses it. The same list makes "Auf dem Wolf", "im
// Burgfelderhof" and "St. Jakobshalle" yield NO candidate at all, which is the
// correct outcome — those are a street, a farmstead and a concert hall that the
// scraper put in the `city` field, and under-reaching is the correct error.
//
// A candidate is a QUESTION, never an answer. The caller resolves it against
// `cities` under the exactly-one-country rule, so a head that matches several
// countries ("Bergen", "Neustadt") yields NULL rather than a coin flip. That
// rule is what bounds the cost of a wrong head to a refusal.
//
// Pure, no I/O.
// ============================================================

/**
 * Leading words that are part of the toponym, not a qualifier — splitting after
 * them loses the place. German/Swiss `Bad`/`Sankt` spa and saint prefixes,
 * preposition-article compounds ("Auf dem Wolf", "Im Burgfelderhof"), and the
 * Romance articles. Lowercased for comparison.
 */
const CITY_HEAD_PREFIXES = new Set([
  'bad', 'sankt', 'st', 'st.', 'saint', 'sainte', 'san', 'santa', 'santo',
  'am', 'an', 'im', 'in', 'auf', 'aus', 'bei', 'vor', 'zur', 'zum', 'zu',
  'le', 'la', 'les', 'de', 'den', 'der', 'das', 'du', 'el', 'il', 'los', 'las',
  'the', 'of', 'upon', 'on', 'under', 'ober', 'unter', 'gross', 'groß', 'klein',
])

/** Shortest head we will accept. Below this a match is coincidence, not a name. */
const MIN_HEAD_LENGTH = 4

function isGuardedHead(head: string): boolean {
  return CITY_HEAD_PREFIXES.has(head.toLowerCase())
}

/**
 * Ordered `cities`-lookup candidates for a possibly district-qualified city
 * string, most-specific first, deduped. Always includes the name as given.
 *
 * Returns at most three entries and never throws. An empty input yields `[]`.
 */
export function cityLookupCandidates(name: string | null | undefined): string[] {
  const tidied = tidy(name ?? '')
  if (!tidied) return []

  const out: string[] = [tidied]
  const push = (c: string) => {
    const v = c.trim()
    if (v.length >= MIN_HEAD_LENGTH && !isGuardedHead(v) && !out.includes(v)) out.push(v)
  }

  // Hyphen first. A hyphenated compound is the dominant shape here
  // (Basel-Stadt, Zürich-Altstetten, Lörrach-Stetten) and the hyphen is an
  // unambiguous separator, where a space may be part of the name.
  const hyphenIdx = tidied.search(/[-–—]/)
  if (hyphenIdx > 0) {
    push(tidied.slice(0, hyphenIdx))
    // Deliberately no space-split on a hyphenated name: taking two bites
    // compounds the guess, and no measured row needs it.
    return out
  }

  // Space only when the name is not hyphenated. "Stuttgart Feuerbach" is the
  // case this serves; the prefix guard is what stops "Bad Säckingen" and
  // "Auf dem Wolf" from reaching it.
  const words = tidied.split(' ')
  if (words.length >= 2 && !isGuardedHead(words[0])) push(words[0])

  return out
}
