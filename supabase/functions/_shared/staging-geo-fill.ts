// Pure decision layer for pipeline-geocode: which gaps a staging row can still
// fill, whether a geocoder answer may be ADOPTED, and what the merge produces.
//
// Separate from pipeline-geocode/index.ts because that file ends in
// `Deno.serve()`, so importing it to test a predicate would start a server.
// Same split, same reason, as backfill-venue-cities/geocode-guard.ts.
//
// No I/O. Unit-tested in staging-geo-fill.test.ts.

import type { PhotonPlace } from './photon.ts'

export type Loc = Record<string, unknown>

export function str(v: unknown): string | null {
  const t = typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''
  return t.length > 0 ? t : null
}

export function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

/** Despaced, diacritic-folded key for name corroboration. Not a slug. */
export function fold(s: string): string {
  // Escapes only — a literal combining-mark range is invisible in a diff.
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** Shortest fold that may corroborate. Below this a match is coincidence. */
export const MIN_CORROBORATION_LENGTH = 4

/**
 * Does the geocoder's answer corroborate the city the row claims?
 *
 * THIS IS THE LOAD-BEARING GUARD OF THE FORWARD ARM, and it exists because the
 * `city` field on scraped rows is not reliably a city. Measured over the 24
 * distinct city strings in the stuck governance cohort on 2026-10-04, nine were
 * something else entirely: a PO box (`Postfach`), districts (`Klybeck-Areal`,
 * `Klybeckquai`), a street (`Erlenstraße`), a farmstead (`im Burgfelderhof`),
 * an area (`Auf dem Wolf`), a canton (`Basel-Stadt`) and a concert hall
 * (`St. Jakobshalle`) — and one row has city and address SWAPPED outright.
 *
 * Forward-geocoding those strings with `limit=1` returns a best match that can
 * be anywhere, and a wrong coordinate is worse than no coordinate: it is
 * indistinguishable from a measured one, and it propagates into country,
 * timezone and the safety gate.
 *
 * CONTAINMENT IS ONE-DIRECTIONAL: the ROW may be more specific than the hit
 * (`Basel-Stadt` against Photon's `Basel`, `Klybeck-Areal` against district
 * `Klybeck`, `Zürich-Altstetten` against `Zurich`), which exact equality
 * refuses. The reverse — accepting a hit whose name merely CONTAINS the row's
 * city — is deliberately absent, and mutation testing is what settled it: no
 * row in the measured cohort needs that direction, and it corroborates a
 * different town whenever the row's name is a prefix of a longer one (`Bern`
 * inside `Berneck`, `Essen` inside `Essenbach`). Do not add it back without a
 * real row that requires it.
 *
 * `name` IS A CANDIDATE ONLY WHEN THE HIT CARRIES NEITHER `city` NOR
 * `district`, and that condition is the whole design rather than a detail.
 *
 * It has to be a candidate at all, because measured against live Photon a
 * CITY-level hit puts the toponym in `properties.name` and returns
 * `city`/`district` UNDEFINED (`Amsterdam, NL` → `name=Amsterdam,
 * city=undefined`). Reading only `city` refused all seven addressless Amsterdam
 * events and the Zürich row — the exact rows this exists to help — while
 * reporting a clean refusal.
 *
 * It has to be CONDITIONAL, because an unconditional `name` arm accepts a
 * common-noun coincidence. Measured: the row whose city is `Postfach` ("PO
 * box") hits an `amenity/post_office` named "Postfachanlage 8037 Zürich 37
 * Wipkingen" — `name` contains the row string, so the row would have adopted an
 * arbitrary post office's coordinates and postcode 8037 against its own stated
 * 8000. A hit that carries `city`/`district` is a feature INSIDE a settlement
 * and the settlement is the thing to corroborate against; only when those are
 * absent is the hit itself a settlement and its name the right comparison.
 *
 * Measured consequence, and it is the intended one: `Postfach`,
 * `St. Jakobshalle`, `Auf dem Wolf` and `Erlenstraße` all refuse, because their
 * hits sit inside Basel or Zürich and the row's string matches neither. Those
 * four are scraper field-mapping defects — a PO box, an arena and two streets
 * in the `city` column — and they belong in front of a human, not in front of a
 * geocoder.
 *
 * WHAT IT STILL REFUSES AND MUST. `Baslerstrasse 7E, Lörrach` resolves to a
 * house in WOLFRATSHAUSEN, BAVARIA — 300 km from Lörrach — and the hit's
 * city/district agree with none of the row's text. That measurement also killed
 * a tempting idea: feeding `cityLookupCandidates`' district-stripped head into
 * the forward QUERY. The head is safe for a `cities` lookup under the
 * exactly-one-country rule and is NOT safe as geocoder input, because `limit=1`
 * always answers something.
 *
 * A hit carrying no name, city or district cannot corroborate — a REFUSAL, not
 * a pass. Absence of evidence is not evidence.
 */
export function cityCorroborates(rowCity: string | null | undefined, hit: PhotonPlace): boolean {
  const row = rowCity ? fold(rowCity) : ''
  if (row.length < MIN_CORROBORATION_LENGTH) return false
  // A settlement-level hit has no enclosing city/district of its own; only then
  // does its own name describe the settlement rather than a feature within one.
  const isSettlementHit = !hit.city && !hit.district
  const candidates = isSettlementHit ? [hit.name] : [hit.city, hit.district]
  for (const candidate of candidates) {
    const h = candidate ? fold(candidate) : ''
    if (h.length < MIN_CORROBORATION_LENGTH) continue
    if (row === h || row.includes(h)) return true
  }
  return false
}

/**
 * May this row be forward-geocoded at all?
 *
 * A bare city name with no street address and no country is the namesake trap:
 * `limit=1` answers with the most prominent `Portland` or `Springfield` and the
 * guard above then corroborates it on the name, because the name really does
 * match. Requiring a street address OR a country means the query carries
 * something that can disambiguate, and the country additionally arms
 * `countryContradicts` downstream.
 *
 * Costs nothing on the cohort this was written for — every addressless row
 * there carries a country (`Amsterdam`/NL, `Zürich`/CH) — and closes the hole
 * before a source without one arrives.
 */
export function mayForwardGeocode(loc: Loc): boolean {
  if (!str(loc.city) && !str(loc.address)) return false
  return Boolean(str(loc.address) || str(loc.country) || str(loc.country_code))
}

// City and district hits are useful locality evidence, not evidence of a
// particular postal address. Reverse hits can also be a nearby unrelated
// building. Only an exact source street + house number may authorize a newly
// supplied premise postcode. Token matching rejects numbers embedded in
// other numbers, ranges, or street-name substrings. Unknown abbreviations
// deliberately fail closed rather than guessing an address.
function premiseTokens(value: string): string[] {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .match(/[\p{L}\p{N}]+(?:[-/][\p{L}\p{N}]+)*/gu) ?? []
}

function sameTokens(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((token, index) => token === b[index])
}

function sourceHasPremiseCandidate(loc: Loc): boolean {
  const street = str(loc.street)
  const house = str(loc.house_number) ?? str(loc.housenumber)
  if (street && house && /^\d/.test(house)) return true
  const address = str(loc.address)
  if (!address) return false
  const tokens = premiseTokens(address)
  return tokens.some(token => /^\d/.test(token)) && tokens.some(token => /\p{L}/u.test(token))
}

export function premisePostalCorroborates(loc: Loc, place: PhotonPlace): boolean {
  const street = str(place.street)
  const house = str(place.houseNumber)
  if (!street || !house || !/^\d/.test(house)) return false
  const streetTokens = premiseTokens(street)
  const houseTokens = premiseTokens(house)
  if (!streetTokens.length || !houseTokens.length || !streetTokens.some(t => /\p{L}/u.test(t))) return false
  const sourceStreet = str(loc.street)
  const sourceHouse = str(loc.house_number) ?? str(loc.housenumber)
  if (sourceStreet && !sameTokens(premiseTokens(sourceStreet), streetTokens)) return false
  if (sourceHouse && !sameTokens(premiseTokens(sourceHouse), houseTokens)) return false
  if (sourceStreet && sourceHouse) return true
  const address = str(loc.address)
  if (!address) return false
  // The postcode or a city elsewhere in the full address cannot stand in
  // for a house number. Require exactly one address segment with the street
  // and number in either common ordering, not a partial house suffix.
  return address.split(/[,;\n]/).some(segment => {
    const tokens = premiseTokens(segment)
    return sameTokens(tokens, [...streetTokens, ...houseTokens]) ||
      sameTokens(tokens, [...houseTokens, ...streetTokens])
  })
}

export type GeoGap = 'coords' | 'country' | 'postal_code' | 'state'

/**
 * Which fields could this row still gain, given what it already has?
 * Empty means leave the row alone — no network call.
 */
export function fillableGaps(loc: Loc): GeoGap[] {
  const gaps: GeoGap[] = []
  if (num(loc.lat) === null || num(loc.lng) === null) gaps.push('coords')
  if (!str(loc.country) && !str(loc.country_code)) gaps.push('country')
  // Do not repeatedly fetch city-only rows just to invent a postcode.
  if (!str(loc.postal_code) && sourceHasPremiseCandidate(loc)) gaps.push('postal_code')
  if (!str(loc.state)) gaps.push('state')
  return gaps
}

/**
 * Merge a Photon answer into a location block, FILL-ONLY, returning a new
 * object and the keys actually written.
 *
 * A source value always outranks the geocoder — the rule pipeline-normalize
 * already applies to its own inline geocode. This is a fallback for absence,
 * never a correction: correcting a stored value is backfill-venue-cities'
 * forward_repair job, which has an audit trail this does not.
 */
export function applyPlace(
  loc: Loc,
  place: PhotonPlace,
  coords?: { lat: number; lng: number } | null,
): { next: Loc; filled: string[] } {
  const next: Loc = { ...loc }
  const filled: string[] = []
  const set = (k: string, v: unknown) => { next[k] = v; filled.push(k) }

  if (coords && (num(loc.lat) === null || num(loc.lng) === null)) {
    set('lat', coords.lat)
    set('lng', coords.lng)
  }
  // `country` holds ISO-2 here. Photon's countrycode is derived from the POINT
  // and is unambiguous — unlike a 2-letter string in a source's own `country`
  // field, which may be a US state code and needs resolve_country_from_text's
  // corroboration (MA→Morocco, SD→Sudan, the 20260807100200 class).
  if (place.countrycode && !str(loc.country) && !str(loc.country_code)) {
    set('country', place.countrycode)
    set('country_code', place.countrycode)
  }
  if (place.postcode && !str(loc.postal_code) && premisePostalCorroborates(loc, place)) {
    set('postal_code', place.postcode)
  }
  if (place.state && !str(loc.state)) set('state', place.state)

  return { next, filled }
}
