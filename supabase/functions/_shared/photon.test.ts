// Behaviour of the shaped Photon adapter against a faked network, through the
// real photon-client transport (komoot mode, no breaker, no metrics sink).
import { assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { __setPhotonTestHooks } from './photon-client.ts'
import { photonForward, photonReverse } from './photon.ts'

const urls: string[] = []
function respond(status: number, body: unknown) {
  urls.length = 0
  __setPhotonTestHooks({
    fetch: (u) => {
      urls.push(u)
      return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
    },
    breaker: { check: () => Promise.resolve(true), fail: () => Promise.resolve(false), ok: () => Promise.resolve() },
    env: () => undefined,
    log: () => {},
    metricsSink: () => Promise.resolve(),
  })
}

const hit = {
  features: [{
    geometry: { coordinates: [4.9, 52.37] },
    properties: { countrycode: 'nl', postcode: ' 1012 ', state: 'North Holland', name: 'Amsterdam', county: 'Amsterdam' },
  }],
}

Deno.test('forward: a hit comes back shaped, with lat/lng in the right order', async () => {
  respond(200, hit)
  const r = await photonForward('Amsterdam, NL', 'test')
  assertEquals(r, {
    lat: 52.37, lng: 4.9, countrycode: 'NL', postcode: '1012', state: 'North Holland',
    city: null, district: null, name: 'Amsterdam',
  })
})

Deno.test('forward and reverse ask for English, so regions group', async () => {
  respond(200, hit)
  await photonForward('x', 'test')
  await photonReverse(52.37, 4.9, 'test')
  assertEquals(urls.length >= 1, true)
  for (const u of urls) assertEquals(new URL(u).searchParams.get('lang'), 'en', u)
})

Deno.test('a genuine miss is null, not a throw', async () => {
  respond(200, { features: [] })
  assertEquals(await photonForward('nowhere', 'test'), null)
  assertEquals(await photonReverse(0, 0, 'test'), null)
})

Deno.test('a rate limit THROWS on both arms instead of reading as a miss', async () => {
  respond(429, {})
  await assertRejects(() => photonForward('x', 'test'), Error, 'photon_rate_limited')
  await assertRejects(() => photonReverse(1, 2, 'test'), Error, 'photon_rate_limited')
})

Deno.test('any other failure THROWS too', async () => {
  respond(503, {})
  await assertRejects(() => photonForward('x', 'test'), Error, 'photon_')
  await assertRejects(() => photonReverse(1, 2, 'test'), Error, 'photon_')
})

Deno.test('forward/reverse preserve street and house evidence when provided', async () => {
  const premise = {
    features: [{
      geometry: { coordinates: [4.9, 52.37] },
      properties: { countrycode: 'nl', postcode: ' 1012 ', state: 'North Holland',
        city: 'Amsterdam', street: ' Example Street ', housenumber: ' 12A ' },
    }],
  }
  respond(200, premise)
  const f = await photonForward('12A Example Street, Amsterdam', 'test')
  assertEquals(f?.street, 'Example Street')
  assertEquals(f?.houseNumber, '12A')
  const r = await photonReverse(52.37, 4.9, 'test')
  assertEquals(r?.street, 'Example Street')
  assertEquals(r?.houseNumber, '12A')
})
