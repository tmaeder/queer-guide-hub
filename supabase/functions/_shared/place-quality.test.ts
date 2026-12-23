import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import { scorePlaceQuality } from './place-quality.ts'

Deno.test('a GeoNames city with name, coordinates and country passes the 40 minimum', () => {
  const row = {
    name: 'Tafí Viejo',
    location: { lat: -26.7333, lng: -65.26146, city: '', country: null, country_code: 'AR' },
    metadata: { timezone: 'America/Argentina/Tucuman' },
  }
  assertEquals(scorePlaceQuality(row), 100)
})

Deno.test('a place with no coordinates and no country stays under the minimum', () => {
  assertEquals(scorePlaceQuality({ name: 'Somewhere' }), 30)
})
