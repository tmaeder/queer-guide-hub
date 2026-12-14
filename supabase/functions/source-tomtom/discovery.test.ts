import { assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import { filterTomTomDiscoveries, hasTomTomDiscoveryEvidence } from './discovery.ts'

Deno.test('TomTom fuzzy matches cannot turn Friendly Grocer into an LGBTQ venue', () => {
  assertEquals(hasTomTomDiscoveryEvidence({
    poi: {
      name: 'Friendly Grocer', url: 'friendlygrocer.com.au/qe-stores-waterloo',
      categories: ['convenience stores', 'shop'],
      classifications: [{ code: 'SHOP', names: [{ name: 'shop' }, { name: 'convenience stores' }] }],
    },
    _search_term: 'LGBTQ friendly', _search_city: 'Sydney, Australia', score: 5.515399456,
  }), false)
})

Deno.test('TomTom discovery requires explicit POI evidence, not friendly, pride or rainbow branding', () => {
  for (const poi of [
    { name: 'Friendly Cafe' }, { name: 'Rainbow Hotel' }, { name: 'Gaylord Hotel' },
    { name: 'The Friendly Thai', url: 'www.friendlythai.com', categories: ['restaurant', 'thai'] },
    { name: 'The Friendly Thai', url: 'www.friendlythaidundas.ca/foodticket/', categories: ['thai'] },
    { name: 'Pride Supermarket', categories: ['shop'] },
  ]) assertEquals(hasTomTomDiscoveryEvidence({ poi, _search_term: 'gay bar' }), false)
  for (const poi of [
    { name: 'Queer Cafe' }, { name: 'Example', categories: ['gay bar'] },
    { name: 'Example', url: 'https://example.org/queer' },
    { name: 'Example', classifications: [{ names: [{ name: 'Lesbian Bar' }] }] },
  ]) assertEquals(hasTomTomDiscoveryEvidence({ poi }), true)
})

Deno.test('known canonical TomTom identities remain available for enrichment', () => {
  const known = { sourceId: 'known', data: { poi: { name: 'Generic Hotel' } } }
  const irrelevant = { sourceId: 'new', data: { poi: { name: 'Friendly Grocer' } } }
  const discovery = { sourceId: 'queer', data: { poi: { name: 'Queer Cafe' } } }
  assertEquals(filterTomTomDiscoveries([known, irrelevant, discovery], new Set(['known'])), [known, discovery])
})
