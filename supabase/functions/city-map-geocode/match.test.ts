import { deepStrictEqual as assertEquals } from 'node:assert/strict'
import type { PhotonFeature } from '../_shared/photon-client.ts'
import { assessCityPoint } from './match.ts'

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
  const match = assessCityPoint([florida, correct], city)
  assertEquals(match.status, 'matched')
  if (match.status === 'matched') {
    assertEquals(match.point.latitude, 44.28)
    assertEquals(match.point.longitude, -73.98)
    assertEquals(match.point.sourceUrl, 'https://www.openstreetmap.org/node/100')
  }
  assertEquals(assessCityPoint([florida], city).status, 'no_verified_match')
})

Deno.test('refuses another country, a venue, and a different locality name', () => {
  assertEquals(assessCityPoint([
    feature(-73.98, 44.28, { countrycode: 'CA' }),
    feature(-73.98, 44.28, { osm_key: 'tourism' }),
    feature(-73.98, 44.28, { name: 'Lake Placid Village Hall' }),
  ], city).status, 'no_verified_match')
})

Deno.test('refuses distinct namesakes without a region and tolerates duplicate points', () => {
  const correct = feature(-73.98, 44.28)
  const close = feature(-73.981, 44.282)
  const florida = feature(-81.35, 27.29, { state: 'Florida' })
  const ambiguous = assessCityPoint([correct, florida], { ...city, regions: [] })
  assertEquals(ambiguous.status, 'ambiguous_match')
  if (ambiguous.status === 'ambiguous_match') {
    assertEquals(ambiguous.candidates.map((candidate) => candidate.regions), [['New York'], ['Florida']])
  }
  assertEquals(assessCityPoint([correct, close], city).status, 'matched')
})

Deno.test('checks coordinate bounds and protects an existing partial coordinate', () => {
  assertEquals(assessCityPoint([feature(0, 0), feature(-73.98, 91)], city).status, 'no_verified_match')
  assertEquals(assessCityPoint([feature(-73.98, 44.28)], { ...city, latitude: 27.29 }).status, 'no_verified_match')
})

Deno.test('matches a verified local-language name with diacritics', () => {
  assertEquals(assessCityPoint([feature(7.21, 46.08, {
    name: 'Le Châble', countrycode: 'CH', state: 'Valais/Wallis',
  })], { ...city, names: ['Le Chable'], countryCode: 'CH', regions: ['Valais'] }).status, 'matched')
})
