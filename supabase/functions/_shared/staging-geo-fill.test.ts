import { assert, assertEquals, assertFalse } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  applyPlace,
  cityCorroborates,
  fillableGaps,
  fold,
  mayForwardGeocode,
  MIN_CORROBORATION_LENGTH,
  premisePostalCorroborates,
} from './staging-geo-fill.ts'
import type { PhotonPlace } from './photon.ts'

// EVERY FIXTURE BELOW IS A REAL PHOTON RESPONSE, captured 2026-10-04 against
// the live service for the real stuck rows in the governance review queue.
// Nothing here is invented: the whole point of the guard is to behave correctly
// on the shapes Photon actually returns, and a hand-written fixture would have
// hidden the two defects that measurement found (a city-level hit leaves `city`
// undefined; a common-noun `name` corroborates by substring).
const hit = (p: Partial<PhotonPlace>): PhotonPlace => ({
  countrycode: null, postcode: null, state: null, city: null, district: null, name: null, ...p,
})

// --- settlement-level hits: name is the ONLY thing populated -----------------
const AMSTERDAM = hit({ name: 'Amsterdam', state: 'North Holland', countrycode: 'NL' })
const ZURICH_CITY = hit({ name: 'Zurich', state: 'Zurich', countrycode: 'CH' })

// --- feature-level hits: city/district populated, name is the feature --------
const POSTFACHANLAGE = hit({
  name: 'Postfachanlage 8037 Zürich 37 Wipkingen', city: 'Zurich', district: 'Kreis 10',
  state: 'Zurich', postcode: '8037', countrycode: 'CH',
})
const AUF_DEM_WOLF = hit({
  name: 'Auf dem Wolf', city: 'Basel', district: 'St. Alban',
  state: 'Basel-City', postcode: '4052', countrycode: 'CH',
})
const ST_JAKOBSHALLE = hit({
  name: 'St. Jakobshalle', city: 'Basel', district: 'St. Alban',
  state: 'Basel-City', postcode: '4127', countrycode: 'CH',
})
const ERLENSTRASSE = hit({
  name: 'Erlenstrasse', city: 'Basel', district: 'Rosental',
  state: 'Basel-City', postcode: '4058', countrycode: 'CH',
})
const WOLFRATSHAUSEN = hit({
  city: 'Wolfratshausen', district: 'Weidach', state: 'Bavaria', countrycode: 'DE',
})
const BIASCA = hit({ city: 'Biasca', state: 'Ticino', postcode: '6710', countrycode: 'CH' })
const BASEL_KLYBECK = hit({
  city: 'Basel', district: 'Klybeck', state: 'Basel-City', postcode: '4057', countrycode: 'CH',
})

Deno.test('fold strips diacritics, case and punctuation', () => {
  assertEquals(fold('Zürich-Altstetten'), 'zurichaltstetten')
  assertEquals(fold('St. Jakobshalle'), 'stjakobshalle')
  assertEquals(fold('Lörrach'), 'lorrach')
})

// ---------------------------------------------------------------------------
// cityCorroborates — the load-bearing guard. PAIRED assertions throughout: the
// legitimate shape must be ACCEPTED and the defective one must be REFUSED. A
// one-sided suite passes just as well against a guard that always returns false.
// ---------------------------------------------------------------------------

Deno.test('settlement-level hit corroborates on name — the rows with no address', () => {
  // Without this arm the seven addressless Amsterdam events and the Zürich row
  // were all refused, which is what measurement caught.
  assert(cityCorroborates('Amsterdam', AMSTERDAM))
  assert(cityCorroborates('Zürich', ZURICH_CITY))
})

Deno.test('feature-level hit does NOT corroborate on its own name', () => {
  // The paired half of the test above. `Postfach` means "PO box": it matches
  // "Postfachanlage…" by substring, and adopting that hit would have written an
  // arbitrary post office's coordinates and postcode 8037 onto a row whose own
  // address says 8000.
  assertFalse(cityCorroborates('Postfach', POSTFACHANLAGE))
  // Same shape: a street and an arena that a scraper put in the `city` column.
  assertFalse(cityCorroborates('Auf dem Wolf', AUF_DEM_WOLF))
  assertFalse(cityCorroborates('St. Jakobshalle', ST_JAKOBSHALLE))
  assertFalse(cityCorroborates('Erlenstraße', ERLENSTRASSE))
})

Deno.test('a row more specific than the hit corroborates', () => {
  // A canton against its city, a district-compound against the city, a
  // city-district against the city. All three are real rows.
  assert(cityCorroborates('Basel-Stadt', hit({ city: 'Basel', state: 'Basel-City' })))
  assert(cityCorroborates('Klybeck-Areal', BASEL_KLYBECK))
  assert(cityCorroborates('Zürich-Altstetten', ZURICH_CITY))
  // Exact match still works.
  assert(cityCorroborates('Basel', BASEL_KLYBECK))
})

Deno.test('a HIT more specific than the row does NOT corroborate', () => {
  // The paired half, and the reason the reverse containment direction is
  // absent: it would accept a different town whenever the row's name is a
  // prefix of a longer one. No measured row needs this direction.
  assertFalse(cityCorroborates('Bern', hit({ city: 'Berneck' })))
  assertFalse(cityCorroborates('Essen', hit({ city: 'Essenbach' })))
  assertFalse(cityCorroborates('Horgen', hit({ name: 'Horgenberg' })))
})

Deno.test('a hit in the wrong region refuses — the 300km case', () => {
  // `Baslerstrasse 7E, Lörrach` really does resolve here.
  assertFalse(cityCorroborates('Lörrach-Stetten', WOLFRATSHAUSEN))
  // And the reverse arm's case: a row claiming Basel whose stored coordinate is
  // 180 km away in Ticino.
  assertFalse(cityCorroborates('Basel', BIASCA))
})

Deno.test('an empty hit cannot corroborate — absence is not evidence', () => {
  assertFalse(cityCorroborates('Amsterdam', hit({})))
  assertFalse(cityCorroborates('Amsterdam', hit({ countrycode: 'NL', state: 'North Holland' })))
})

Deno.test('a too-short row city cannot corroborate', () => {
  assertEquals(MIN_CORROBORATION_LENGTH, 4)
  assertFalse(cityCorroborates('Ulm', hit({ name: 'Ulm' })))
  assertFalse(cityCorroborates(null, AMSTERDAM))
  assertFalse(cityCorroborates(undefined, AMSTERDAM))
  // Paired: one character more and it resolves, so the refusals above are the
  // length floor and not a broken comparison.
  assert(cityCorroborates('Bonn', hit({ name: 'Bonn' })))
})

// ---------------------------------------------------------------------------
// mayForwardGeocode — the namesake gate
// ---------------------------------------------------------------------------

Deno.test('a bare city with no address and no country is refused', () => {
  // `limit=1` would answer with the most prominent Portland and the name arm
  // would then corroborate it, because the name genuinely matches.
  assertFalse(mayForwardGeocode({ city: 'Portland' }))
  assertFalse(mayForwardGeocode({}))
  assertFalse(mayForwardGeocode({ country: 'US' }))
})

Deno.test('a city with EITHER an address or a country is allowed', () => {
  assert(mayForwardGeocode({ city: 'Amsterdam', country: 'NL' }))
  assert(mayForwardGeocode({ city: 'Lörrach-Stetten', address: 'Baslerstrasse 7E' }))
  assert(mayForwardGeocode({ city: 'Amsterdam', country_code: 'NL' }))
  assert(mayForwardGeocode({ address: 'Spuistraat 216' }))
})

// ---------------------------------------------------------------------------
// fillableGaps — no gap means no network call
// ---------------------------------------------------------------------------

Deno.test('a complete location has no fillable gaps', () => {
  assertEquals(
    fillableGaps({ lat: 52.37, lng: 4.89, country: 'NL', postal_code: '1012', state: 'North Holland' }),
    [],
  )
})

Deno.test('each missing field is reported, and country_code counts as country', () => {
  assertEquals(fillableGaps({}), ['coords', 'country', 'state'])
  assertEquals(fillableGaps({ address: 'Main Street 12' }), ['coords', 'country', 'postal_code', 'state'])
  assertEquals(fillableGaps({ lat: 1, lng: 2, country_code: 'CH', postal_code: '4051', state: 'BS' }), [])
  // A string coordinate is still a coordinate — staging jsonb round-trips these.
  assertEquals(fillableGaps({ lat: '47.5', lng: '7.5', country: 'CH', postal_code: '4051', state: 'BS' }), [])
  // Empty string is absence, not a value.
  assert(fillableGaps({ lat: 1, lng: 2, country: '', postal_code: '4051', state: 'BS' }).includes('country'))
})

// ---------------------------------------------------------------------------
// applyPlace — FILL-ONLY
// ---------------------------------------------------------------------------

Deno.test('a source value outranks the geocoder', () => {
  const loc = { city: 'Basel', country: 'CH', postal_code: '4051', state: 'Basel-Stadt' }
  const { next, filled } = applyPlace(loc, POSTFACHANLAGE)
  assertEquals(filled, [])
  assertEquals(next.country, 'CH')
  assertEquals(next.postal_code, '4051')
  assertEquals(next.state, 'Basel-Stadt')
})

Deno.test('city-only hit fills locality fields but does not manufacture a premise postcode', () => {
  const { next, filled } = applyPlace({ city: 'Rodersdorf' }, hit({
    countrycode: 'CH', postcode: '4118', state: 'Solothurn',
  }))
  assertEquals(filled, ['country', 'country_code', 'state'])
  assertEquals(next.country, 'CH')
  assertEquals(next.country_code, 'CH')
  assertFalse('postal_code' in next)
  assertEquals(next.state, 'Solothurn')
  // Untouched.
  assertEquals(next.city, 'Rodersdorf')
})

Deno.test('coordinates are written only when both are absent', () => {
  const a = applyPlace({ city: 'Amsterdam' }, AMSTERDAM, { lat: 52.37, lng: 4.89 })
  assert(a.filled.includes('lat') && a.filled.includes('lng'))
  assertEquals(a.next.lat, 52.37)

  // Already has coordinates: the geocoder must not move them.
  const b = applyPlace({ lat: 1, lng: 2, city: 'Amsterdam' }, AMSTERDAM, { lat: 52.37, lng: 4.89 })
  assertFalse(b.filled.includes('lat'))
  assertEquals(b.next.lat, 1)
})

Deno.test('applyPlace does not mutate its input', () => {
  const loc = { city: 'Rodersdorf' }
  applyPlace(loc, hit({ countrycode: 'CH', postcode: '4118' }))
  assertEquals(loc, { city: 'Rodersdorf' })
})

Deno.test('a hit with nothing to give writes nothing', () => {
  const { filled } = applyPlace({ city: 'Amsterdam' }, hit({}))
  assertEquals(filled, [])
})

// Synthetic regression fixtures for the observed city-only staging class:
// a postal answer is usable only when the source independently identifies
// the same premise. No live venue data or postcode is mutated by these tests.
const PREMISE = hit({ city: 'Example City', countrycode: 'AR', state: 'Example State',
  street: 'Calle Ejemplo', houseNumber: '1660', postcode: 'C1414ABC' })

Deno.test('exact source premise can fill missing postcode in either address order', () => {
  for (const loc of [
    { city: 'Example City', address: 'Calle Ejemplo 1660, Example City' },
    { city: 'Example City', address: '1660 Calle Ejemplo; Example City' },
    { city: 'Example City', street: 'Cálle Ejemplo', house_number: '1660' },
  ]) {
    assert(premisePostalCorroborates(loc, PREMISE))
    const { next, filled } = applyPlace(loc, PREMISE)
    assertEquals(next.postal_code, 'C1414ABC')
    assert(filled.includes('postal_code'))
    assertFalse('postal_code' in loc)
  }
})

Deno.test('city-only, street-only, neighboring or conflicting premises never supply a postcode', () => {
  for (const loc of [
    { city: 'Example City' },
    { city: 'Example City', address: 'Example City' },
    { city: 'Example City', address: 'Calle Ejemplo' },
    { city: 'Example City', address: 'Calle Ejemplo 16601' },
    { city: 'Example City', address: 'Calle Ejemplo 1660 A' },
    { city: 'Example City', address: 'Calle Ejemplo 1660-1670' },
    { city: 'Example City', address: 'Calle Ejemplos 1660' },
    { city: 'Example City', address: 'Calle Ejemplo 1660', street: 'Calle Otra' },
    { city: 'Example City', address: 'Calle Ejemplo, Example City 1660' },
  ]) {
    assertFalse(premisePostalCorroborates(loc, PREMISE))
    const { next, filled } = applyPlace(loc, PREMISE)
    assertFalse('postal_code' in next)
    assertFalse(filled.includes('postal_code'))
  }
  const source = { city: 'Example City', address: 'Calle Ejemplo 1660' }
  for (const place of [hit({ name: 'Example City', postcode: 'C1414ABC' }),
    hit({ street: 'Calle Ejemplo', postcode: 'C1414ABC' }),
    hit({ street: 'Calle Ejemplo', houseNumber: '1661', postcode: 'C1414DEF' })]) {
    assertFalse(premisePostalCorroborates(source, place))
    assertFalse('postal_code' in applyPlace(source, place).next)
  }
})
Deno.test('city-only postal gap is not retryable once locality fields are populated', () => {
  const loc = { city: 'Example City', address: 'Example City', country: 'AR',
    state: 'Example State', lat: -34.6, lng: -58.4 }
  assertEquals(fillableGaps(loc), [])
  assertEquals(fillableGaps({ ...loc, address: 'Calle Ejemplo 1660' }), ['postal_code'])
  assertEquals(applyPlace({ ...loc, postal_code: 'source-postcode' }, PREMISE).next.postal_code, 'source-postcode')
})
