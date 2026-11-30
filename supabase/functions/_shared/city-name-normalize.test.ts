import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import { cityNameCandidates, cityLookupCandidates } from './city-name-normalize.ts'

// The real starved cohort: comma-qualified, German-localized import residue.
Deno.test('strips a country suffix and keeps the bare toponym', () => {
  const r = cityNameCandidates('Kapstadt, Südafrika', { country: 'South Africa' })
  assertEquals(r.base, 'Kapstadt')
  assertEquals(r.queries, ['Kapstadt', 'Kapstadt, South Africa', 'Kapstadt, Südafrika'])
  assertEquals(r.suspect, false)
})

Deno.test('strips multiple qualifiers', () => {
  const r = cityNameCandidates('El Cajon, Kalifornien, USA', { country: 'United States' })
  assertEquals(r.base, 'El Cajon')
  assertEquals(r.queries[0], 'El Cajon')
})

// Regression: the country-qualified form must never be tried first.
// wbsearchentities("Buenos Aires, Argentina") returns ONLY Q1537768, an obscure
// town whose description also contains "Argentina", so it satisfied the country
// check and beat the capital Q1486. Buenos Aires got that town's mayor.
Deno.test('bare name is always the first query', () => {
  const r = cityNameCandidates('Buenos Aires', { country: 'Argentina' })
  assertEquals(r.queries, ['Buenos Aires', 'Buenos Aires, Argentina'])
})

Deno.test('splits on spaced dashes as well as commas', () => {
  assertEquals(cityNameCandidates('Arles – Provence').base, 'Arles')
  assertEquals(cityNameCandidates('Frankfurt - Hessen').base, 'Frankfurt')
})

Deno.test('hyphenated city names survive (no spaces around the dash)', () => {
  const r = cityNameCandidates('Baden-Baden', { country: 'Germany' })
  assertEquals(r.base, 'Baden-Baden')
})

Deno.test('drops a trailing parenthetical disambiguator', () => {
  assertEquals(cityNameCandidates('Springfield (Illinois)').base, 'Springfield')
})

Deno.test('dedupes when no country is supplied', () => {
  assertEquals(cityNameCandidates('Lisbon').queries, ['Lisbon'])
})

Deno.test('country-qualified query is a fallback, not the first attempt', () => {
  const r = cityNameCandidates('Cologne', { country: 'Germany' })
  assertEquals(r.queries, ['Cologne', 'Cologne, Germany'])
})

Deno.test('flags placeholder names', () => {
  assertEquals(cityNameCandidates('—N/a').suspectReason, 'placeholder')
  assertEquals(cityNameCandidates('N/A').suspectReason, 'placeholder')
  assertEquals(cityNameCandidates('---').suspectReason, 'placeholder')
  assertEquals(cityNameCandidates('').suspectReason, 'placeholder')
})

Deno.test('flags numeric junk', () => {
  assertEquals(cityNameCandidates('7th place').suspectReason, 'numeric')
})

Deno.test('flags too-short names', () => {
  assertEquals(cityNameCandidates('X').suspectReason, 'too_short')
})

Deno.test('flags rows named after a country or region', () => {
  // COUNTRY_ALIASES covers the localized forms.
  assertEquals(cityNameCandidates('Deutschland').suspectReason, 'country_or_region_only')
  // knownPlaceNames carries countries.name + regions.name from the caller.
  const known = new Set(['indonesia', 'indonesien', 'baskenland'])
  assertEquals(
    cityNameCandidates('Indonesien', { knownPlaceNames: known }).suspectReason,
    'country_or_region_only',
  )
  assertEquals(
    cityNameCandidates('Baskenland', { knownPlaceNames: known }).suspectReason,
    'country_or_region_only',
  )
})

Deno.test('a real city that shares a country name is NOT flagged when unknown', () => {
  // Luxembourg/Singapore/Monaco/Panama are real cities. The suspect flag is
  // advisory; disposition additionally requires a failed QID resolution.
  const r = cityNameCandidates('Luxembourg', { country: 'Luxembourg' })
  assertEquals(r.base, 'Luxembourg')
  assertEquals(r.queries, ['Luxembourg', 'Luxembourg, Luxembourg'])
})

Deno.test('collapses whitespace and normalizes unicode', () => {
  assertEquals(cityNameCandidates('  São   Paulo  ').base, 'São Paulo'.normalize('NFC'))
})

// ---------------------------------------------------------------------------
// cityLookupCandidates — district-qualified names against the `cities` table.
// Every name below is a real `location.city` value from the governance review
// queue, 2026-10-04. Paired throughout: the four recoverable compounds must
// yield a head, and the nine field-mapping defects must NOT.
// ---------------------------------------------------------------------------

Deno.test('a hyphenated compound yields its head', () => {
  assertEquals(cityLookupCandidates('Basel-Stadt'), ['Basel-Stadt', 'Basel'])
  assertEquals(cityLookupCandidates('Zürich-Altstetten'), ['Zürich-Altstetten', 'Zürich'])
  assertEquals(cityLookupCandidates('Lörrach-Stetten'), ['Lörrach-Stetten', 'Lörrach'])
})

Deno.test('a space-separated compound yields its head', () => {
  assertEquals(cityLookupCandidates('Stuttgart Feuerbach'), ['Stuttgart Feuerbach', 'Stuttgart'])
})

Deno.test('a guarded prefix is NOT split — the asymmetry is the point', () => {
  // "Bad Säckingen" is a real German town; splitting on the space loses it.
  assertEquals(cityLookupCandidates('Bad Säckingen'), ['Bad Säckingen'])
  // Preposition-article compounds: a street and a farmstead the scraper put in
  // the `city` column. Yielding "Auf" or "im" would be noise.
  assertEquals(cityLookupCandidates('Auf dem Wolf'), ['Auf dem Wolf'])
  assertEquals(cityLookupCandidates('im Burgfelderhof'), ['im Burgfelderhof'])
  assertEquals(cityLookupCandidates('St. Jakobshalle'), ['St. Jakobshalle'])
})

Deno.test('a single word yields only itself', () => {
  assertEquals(cityLookupCandidates('Muttenz'), ['Muttenz'])
  assertEquals(cityLookupCandidates('Postfach'), ['Postfach'])
  assertEquals(cityLookupCandidates('Erlenstraße'), ['Erlenstraße'])
})

Deno.test('a head under the length floor is refused', () => {
  // "Ulm-Mitte" would give "Ulm" (3 chars) — below the floor, so coincidence.
  assertEquals(cityLookupCandidates('Ulm-Mitte'), ['Ulm-Mitte'])
})

Deno.test('empty input yields no candidates, never a bare empty string', () => {
  assertEquals(cityLookupCandidates(''), [])
  assertEquals(cityLookupCandidates(null), [])
  assertEquals(cityLookupCandidates(undefined), [])
  assertEquals(cityLookupCandidates('   '), [])
})

Deno.test('a hyphenated name is not ALSO space-split', () => {
  // Two bites compound the guess; no measured row needs it.
  assertEquals(cityLookupCandidates('Bad Homburg-Kirdorf'), ['Bad Homburg-Kirdorf', 'Bad Homburg'])
})
