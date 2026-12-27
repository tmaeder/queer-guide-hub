import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import { swissEvidence, venueKeys, type KnownSwiss, type PlaceFacts } from './place.ts'

const known: KnownSwiss = {
  cities: new Set(['zurich', 'zürich', 'baden', 'bern', 'konolfingen']),
  venues: new Set([...venueKeys('WERKK', 'Baden', 'Schmiedestrasse'), ...venueKeys('Artemiss', 'Biel/Bienne', 'Unionsgasse 11')]),
}
const none: KnownSwiss = { cities: new Set(), venues: new Set() }
const at = (facts: Partial<PlaceFacts>, data = known) =>
  swissEvidence({ city: null, postal: null, venue: null, address: null, links: [], ...facts }, data)

// Rows as the feed published them on 2026-12-27.
Deno.test('a Swiss postcode with its own town is evidence', () => {
  assertEquals(at({ city: 'Zürich', postal: '8003' }, none), 'postal_code')
  assertEquals(at({ city: 'Bienne', postal: '2504' }, none), 'postal_code')
  assertEquals(at({ city: 'Genf', postal: '1204' }, none), 'postal_code')
})

Deno.test('a venue we hold in Switzerland is evidence, by town or by street', () => {
  assertEquals(at({ city: 'Baden', venue: 'WERKK', address: 'Schmiedestrasse' }), 'known_venue')
  assertEquals(at({ city: 'Biel', venue: 'Artemiss', address: 'Unionsgasse 11' }), 'known_venue')
  assertEquals(at({ city: 'Baden', venue: 'Artemiss' }), null)
})

Deno.test('a Swiss website counts only for a town we know there', () => {
  assertEquals(at({ city: 'Konolfingen', links: ['https://kiju-konolfingen.ch/x'] }), 'swiss_website')
  assertEquals(at({ city: 'Berlin', links: ['https://www.naked-men.ch/berlin/'] }), null)
  assertEquals(at({ city: 'Bern', links: ['https://www.display-magazin.ch/events/x/'] }), null)
  assertEquals(at({ city: 'Bern', links: ['not a url', null, 'https://example.ch.evil.test/'] }), null)
})

Deno.test('ambiguous towns without a second signal stay unknown', () => {
  for (const city of ['Baden', 'Zurich', 'Geneva', 'Wabern', 'Berlin', 'Wuppertal', '']) assertEquals(at({ city }), null)
})

Deno.test('Zürich, Genf and Genève name one city each', () => {
  for (const city of ['Zürich', 'Genf', 'Genève', ' LUZERN ']) assertEquals(at({ city }, none), 'unambiguous_city')
})

Deno.test('a postcode that contradicts the town wins over its name', () => {
  assertEquals(at({ city: 'Lausanne', postal: '10115' }), null)
  assertEquals(at({ city: 'Baden', postal: '2500', links: ['https://a.ch/'] }), null)
})
