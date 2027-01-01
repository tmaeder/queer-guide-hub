import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { namesAgree, pickCandidate, verifyDetails } from './tripadvisor-match.ts'

const venue = { name: "Reno's Relax", latitude: 47.3769, longitude: 8.5417, website: 'https://renos.ch', phone: null }

Deno.test('names: punctuation and containment', () => {
  assertEquals(namesAgree("Reno's Relax", 'Renos Relax Sauna'), true)
  assertEquals(namesAgree('Bar', 'Bar 21'), false)
  assertEquals(namesAgree('Café Müller', 'Cafe Muller'), true)
  assertEquals(namesAgree('Eagle', 'Golden Eagle Hotel'), false)
})

Deno.test('pick: none, one, ambiguous', () => {
  assertEquals(pickCandidate(venue, [{ location_id: '1', name: 'Kebab Haus' }]), null)
  assertEquals(pickCandidate(venue, [{ location_id: '1', name: 'Renos Relax' }, { location_id: '2', name: 'Kebab' }]), { location_id: '1', name: 'Renos Relax' })
  assertEquals(pickCandidate(venue, [{ location_id: '1', name: 'Renos Relax' }, { location_id: '2', name: 'Renos Relax Sauna' }]), 'ambiguous')
})

Deno.test('verify: distance, name, rating bounds', () => {
  const near = { location_id: '1', name: 'Renos Relax', latitude: '47.3770', longitude: '8.5418', rating: '4.5', num_reviews: '120' }
  assertEquals(verifyDetails(venue, near), { ok: true, rating: 4.5, reviews: 120, distance: verifyDetails(venue, near).ok ? (verifyDetails(venue, near) as { distance: number }).distance : 0 })
  assertEquals(verifyDetails(venue, { ...near, latitude: '47.40' }).ok, false)
  assertEquals(verifyDetails(venue, { ...near, name: 'Other Place' }).ok, false)
  assertEquals(verifyDetails(venue, { ...near, name: 'Other Place', website: 'http://www.renos.ch/de' }).ok, true)
  assertEquals((verifyDetails(venue, { ...near, rating: '9' }) as { rating: number | null }).rating, null)
  assertEquals(verifyDetails(venue, { ...near, latitude: undefined, longitude: undefined }).ok, false)
})
