import { deepStrictEqual as assertEquals } from 'node:assert/strict'
import type { PhotonFeature } from '../_shared/photon-client.ts'
import { matchCityPoint } from './match.ts'

function feature(longitude: number, latitude: number, overrides: Record<string, unknown> = {}): PhotonFeature {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [longitude, latitude] },
    properties: {
      name: 'Lake Placid',
      countrycode: 'US',
      state: 'New York',
      osm_key: 'place',
      osm_value: 'village',
      osm_type: 'N',
      osm_id: 100,
      ...overrides,
    },
  }
}

const city = {
  names: ['Lake Placid'],
  countryCode: 'US',
  regions: ['New York', 'US-NY'],
  latitude: null,
  longitude: null,
}

Deno.test('accepts a verified locality in the recorded region', () => {
  const correct = feature(-73.98, 44.28)
  const florida = feature(-81.35, 27.29, { state: 'Florida' })
  assertEquals(matchCityPoint([florida, correct], city), {
    latitude: 44.28,
    longitude: -73.98,
    sourceUrl: 'https://www.openstreetmap.org/node/100',
  })
  assertEquals(matchCityPoint([florida], city), null)
})

Deno.test('refuses another country, a venue, and a different locality name', () => {
  assertEquals(matchCityPoint([
    feature(-73.98, 44.28, { countrycode: 'CA' }),
    feature(-73.98, 44.28, { osm_key: 'tourism' }),
    feature(-73.98, 44.28, { name: 'Lake Placid Village Hall' }),
  ], city), null)
})

Deno.test('refuses distinct namesakes without a region and tolerates duplicate points', () => {
  const correct = feature(-73.98, 44.28)
  const close = feature(-73.981, 44.282)
  const florida = feature(-81.35, 27.29, { state: 'Florida' })
  assertEquals(matchCityPoint([correct, florida], { ...city, regions: [] }), null)
  assertEquals(matchCityPoint([correct, close], city)?.latitude, 44.28)
})

Deno.test('checks coordinate bounds and protects an existing partial coordinate', () => {
  assertEquals(matchCityPoint([feature(0, 0), feature(-73.98, 91)], city), null)
  assertEquals(matchCityPoint([feature(-73.98, 44.28)], { ...city, latitude: 27.29 }), null)
})

Deno.test('matches a verified local-language name with diacritics', () => {
  assertEquals(matchCityPoint([feature(7.21, 46.08, {
    name: 'Le Châble', countrycode: 'CH', state: 'Valais/Wallis',
  })], { ...city, names: ['Le Chable'], countryCode: 'CH', regions: ['Valais'] })?.latitude, 46.08)
})
