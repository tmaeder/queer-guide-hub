import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import {
  CONTROL_QUERY_MIN_ELEMENTS,
  OVERPASS_ENDPOINTS,
  RETRYABLE_PROBE_VERDICTS,
  classifyOverpassResponse,
  isPlanetControlResult,
  pickMatchingElement,
} from './overpass.ts'

// --- trap 1: an empty 200 is not an answer -----------------------------------

Deno.test('empty 200 WITH a remark is a timeout, never "nothing is there"', () => {
  assertEquals(
    classifyOverpassResponse(200, { elements: [], remark: 'runtime error: Query timed out in "query" at line 3' }),
    'timeout',
  )
  // A remark can also ride along with partial results — still not trustworthy.
  assertEquals(
    classifyOverpassResponse(200, { elements: [{ id: 1 }], remark: 'Query ran out of memory' }),
    'timeout',
  )
})

Deno.test('empty 200 with NO remark is REGIONAL — condemn, do not retry', () => {
  // overpass.osm.ch is a Switzerland-only extract and answers the rest of the
  // planet with a clean empty 200 and no remark at all. Pinned to a third of a
  // 487-city run it cached "no network" for ~450 cities.
  assertEquals(classifyOverpassResponse(200, { elements: [] }), 'regional')
})

Deno.test('busy and regional are different verdicts and must not be merged', () => {
  // After a few thousand requests both real mirrors 504 for a while. Treating
  // that as unhealthy aborts a run that would be fine ten minutes later.
  assertEquals(classifyOverpassResponse(504, {}), 'busy')
  assertEquals(classifyOverpassResponse(502, {}), 'busy')
  assertEquals(classifyOverpassResponse(429, {}), 'busy')
  assertEquals(classifyOverpassResponse(400, {}), 'error')
  assertEquals(classifyOverpassResponse(403, {}), 'error')
})

Deno.test('a non-empty 200 with no remark is the only "ok"', () => {
  assertEquals(classifyOverpassResponse(200, { elements: [{ id: 1, tags: {} }] }), 'ok')
})

Deno.test('busy is RETRYABLE and regional is TERMINAL — the probe must not conflate them', () => {
  // Measured on prod 2026-09-02: overpass-api.de answered 504 and then 200 to
  // the identical control query seconds apart, and both mirrors 504'd in the
  // same window. So a mirror that answers `busy` deserves a second ask, while
  // `regional` is a property of the endpoint that no retry can change.
  //
  // Conflating them cost the job its first live stall: a single-shot probe
  // condemned both healthy mirrors, the run wrote nothing, and it filed itself
  // as an error against the auto-pause counter.
  assertEquals(RETRYABLE_PROBE_VERDICTS.has('busy'), true)
  assertEquals(RETRYABLE_PROBE_VERDICTS.has('timeout'), true)
  assertEquals(RETRYABLE_PROBE_VERDICTS.has('regional'), false, 'a regional extract is never worth re-asking')
  assertEquals(RETRYABLE_PROBE_VERDICTS.has('error'), false)
})

// --- trap 2: probe every endpoint with a planet control query ----------------

Deno.test('the endpoint list holds only planet mirrors', () => {
  const parsedEndpoints = OVERPASS_ENDPOINTS.map((url) => new URL(url))

  for (const endpoint of parsedEndpoints) {
    assertEquals(endpoint.hostname === 'overpass.osm.ch', false, 'the Swiss extract must never be listed')
    assertEquals(endpoint.protocol, 'https:')
  }

  assertEquals(OVERPASS_ENDPOINTS.length >= 2, true, 'one mirror is not a fallback')
  assertEquals(
    parsedEndpoints.some((endpoint) =>
      endpoint.hostname === 'overpass.private.coffee' && endpoint.pathname === '/api/interpreter'
    ),
    true,
  )
  assertEquals(
    parsedEndpoints.some((endpoint) => endpoint.hostname === 'kumi.systems'),
    false,
    'use the current operator endpoint',
  )
})

Deno.test('the control query needs real elements, not merely a 200', () => {
  const enough = { elements: Array.from({ length: CONTROL_QUERY_MIN_ELEMENTS }, (_, i) => ({ id: i })) }
  assertEquals(isPlanetControlResult(200, enough), true)
  assertEquals(isPlanetControlResult(200, { elements: [{ id: 1 }] }), false)
  assertEquals(isPlanetControlResult(200, { elements: [] }), false)
  assertEquals(isPlanetControlResult(504, enough), false)
})

// --- matching: proximity alone may never attribute a claim -------------------

const el = (id: number, name: string, tags: Record<string, string> = {}) =>
  ({ type: 'node', id, tags: { name, ...tags } })

Deno.test('a name match inside the radius is required — proximity alone is not enough', () => {
  const elements = [el(1, 'Kreuzberg Apotheke', { wheelchair: 'no' }), el(2, 'SchwuZ', { wheelchair: 'yes' })]
  assertEquals(pickMatchingElement(elements, 'SchwuZ').element?.id, 2)
  // The pharmacy next door is not our bar. Attributing its wheelchair=no would
  // be a wrong access claim about a door we never checked.
  assertEquals(pickMatchingElement(elements, 'Café Tasso').reason, 'no_match')
})

Deno.test('name comparison is normalised, not literal', () => {
  const elements = [el(1, 'Café  Möbel-Olfe')]
  assertEquals(pickMatchingElement(elements, 'cafe mobel olfe').element?.id, 1)
})

Deno.test('two same-named candidates BLOCK rather than guess', () => {
  // A null result is recoverable; a wrong one is not. Same rule as the
  // same-name city collisions.
  const elements = [el(1, 'Roses', { wheelchair: 'yes' }), el(2, 'Roses', { wheelchair: 'no' })]
  const r = pickMatchingElement(elements, 'Roses')
  assertEquals(r.reason, 'ambiguous')
  assertEquals(r.element, undefined)
})

Deno.test('an exact OSM id wins outright and skips name matching entirely', () => {
  // The venue already carries this element's id in venue_sources, so identity is
  // known and there is nothing to infer.
  const elements = [el(1, 'Old Signboard Name', { wheelchair: 'yes' }), el(2, 'SchwuZ')]
  assertEquals(pickMatchingElement(elements, 'SchwuZ', 'node/1').element?.id, 1)
})

Deno.test('a stale OSM id that is no longer nearby falls back to the name', () => {
  const elements = [el(2, 'SchwuZ', { wheelchair: 'yes' })]
  assertEquals(pickMatchingElement(elements, 'SchwuZ', 'node/999').element?.id, 2)
})

Deno.test('unnamed elements are never candidates', () => {
  const elements = [{ type: 'node', id: 7, tags: { wheelchair: 'yes' } }]
  assertEquals(pickMatchingElement(elements, 'SchwuZ').reason, 'no_match')
})

Deno.test('an empty element list is no_match, and the caller treats it as unknown', () => {
  assertEquals(pickMatchingElement([], 'SchwuZ').reason, 'no_match')
})

Deno.test('successful HTTP without an Overpass element array remains unknown', () => {
  assertEquals(classifyOverpassResponse(200, null), 'busy')
  assertEquals(classifyOverpassResponse(200, {}), 'error')
  assertEquals(classifyOverpassResponse(200, { remark: 'runtime error: missing database' }), 'timeout')
  assertEquals(classifyOverpassResponse(200, { elements: [] }), 'regional')
  assertEquals(isPlanetControlResult(200, null), false)
})

Deno.test('elementsNear assigns a batch answer back to each venue by distance', async () => {
  const { elementsNear, buildBatchAroundQuery } = await import('./overpass-batch.ts')
  const elements = [
    { type: 'node', id: 1, lat: 52.5000, lon: 13.4000, tags: { name: 'A' } }, // at venue 1
    { type: 'node', id: 2, lat: 52.5010, lon: 13.4000, tags: { name: 'B' } }, // ~111 m away: outside 60 m
    { type: 'way', id: 3, center: { lat: 52.5012, lon: 13.4000 }, tags: { name: 'C' } }, // ~133 m centre: inside 60+100
    { type: 'node', id: 4, lat: 48.1, lon: 11.5, tags: { name: 'D' } }, // the other venue in the batch
  ]
  assertEquals(elementsNear(elements, 52.5, 13.4, 60).map((e) => e.id), [1, 3])
  assertEquals(elementsNear(elements, 48.1, 11.5, 60).map((e) => e.id), [4])
  const q = buildBatchAroundQuery([{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }], 60)
  assertEquals(q.match(/around:60,/g)?.length, 8) // 2 points x amenity/tourism/leisure/shop
})
