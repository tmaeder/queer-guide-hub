import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { wikipediaCandidate } from './wiki-candidate.ts'

const thumb = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d1/Torrance_CA_City_Hall.jpg/330px-Torrance_CA_City_Hall.jpg?utm_source=en.wikipedia.org'
const prov = (identity: string) => ({ image_url: { candidates: [{ value: thumb, source: 'wikipedia', source_identity: identity, source_url: 'https://en.wikipedia.org/wiki/Torrance' }] } })

Deno.test('uses the photo only when its QID is the city QID, upsized to 1280px', () => {
  const c = wikipediaCandidate({ wikidata_qid: 'Q489197', field_provenance: prov('Q489197:Torrance, California') })
  assertEquals(c?.url, 'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d1/Torrance_CA_City_Hall.jpg/1280px-Torrance_CA_City_Hall.jpg')
  assertEquals(wikipediaCandidate({ wikidata_qid: 'Q1', field_provenance: prov('Q489197:Torrance, California') }), null)
  assertEquals(wikipediaCandidate({ wikidata_qid: null, field_provenance: prov('Q489197:Torrance, California') }), null)
})

Deno.test('reads the candidate kept under a quarantined previous image', () => {
  const fp = { image_url: { previous_provenance: prov('Q2:Heide').image_url } }
  assertEquals(wikipediaCandidate({ wikidata_qid: 'Q2', field_provenance: fp })?.source, 'wikipedia')
})

Deno.test('skips an SVG locator map', () => {
  const svg = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a1/Colombia_-_Casanare_-_Man%C3%AD.svg/330px-Colombia_-_Casanare_-_Man%C3%AD.svg.png'
  const fp = { image_url: { candidates: [{ value: svg, source: 'wikipedia', source_identity: 'Q3' }] } }
  assertEquals(wikipediaCandidate({ wikidata_qid: 'Q3', field_provenance: fp }), null)
})
