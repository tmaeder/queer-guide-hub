import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import { enrichListings, type EnrichLimits, type Listing } from './enrich.ts'

const limits: EnrichLimits = { timeoutMs: 30, maxPageBytes: 1000, maxRunBytes: 1500, runBudgetMs: 60_000 }
const listing = (id: string): Listing => ({ id, external_url: `https://shop.example/${id}`, affiliate_url: null, description: null, images: [] })
const page = (body: BodyInit, init: ResponseInit = {}) => new Response(body, { headers: { 'content-type': 'text/html' }, ...init })
const product = { description: 'A long enough description of a real product, sixty characters.', images: ['https://shop.example/a.jpg'], descMethod: 'jsonld', imgMethod: 'jsonld', hasProductSchema: true, notFound: false } as const

function run(ids: string[], fetcher: typeof fetch, over: Record<string, unknown> = {}) {
  const writes: Record<string, Record<string, unknown>> = {}
  return enrichListings(ids.map(listing), {
    fetcher, limits, extract: () => ({ ...product, images: [...product.images] }),
    write: (id, update) => { writes[id] = update; return Promise.resolve(null) },
    ...over,
  }).then((report) => ({ report, writes }))
}

Deno.test('a product page fills the gaps and is verified', async () => {
  const { report, writes } = await run(['a'], () => Promise.resolve(page('<html>')))
  assertEquals([report.items_succeeded, report.items_failed, report.verified, report.desc_filled, report.img_filled], [1, 0, 1, 1, 1])
  assertEquals(typeof writes.a.last_verified_at, 'string')
})

Deno.test('a server that never answers or stalls mid-body times out, is counted and not verified', async () => {
  const hang = ((_url: string, init: RequestInit) => new Promise((_ok, fail) => {
    init.signal!.addEventListener('abort', () => fail(new DOMException('aborted', 'AbortError')))
  })) as unknown as typeof fetch
  const stall = ((_url: string, init: RequestInit) => Promise.resolve(page(new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode('<html>'))
      init.signal!.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')))
    },
  })))) as unknown as typeof fetch
  for (const fetcher of [hang, stall]) {
    const { report, writes } = await run(['a'], fetcher)
    assertEquals([report.fetch_fail, report.items_failed, report.items_succeeded, report.verified], [1, 1, 0, 0])
    assertEquals(writes.a.link_health, 'timeout')
    assertEquals('last_verified_at' in writes.a, false)
    assertEquals('status' in writes.a, false)
  }
})

Deno.test('an oversized page is not parsed, announced or not', async () => {
  let extracted = 0
  const extract = () => { extracted++; return { ...product, images: [] } }
  for (const fetcher of [
    () => Promise.resolve(page('x'.repeat(1001))),
    () => Promise.resolve(page('x', { headers: { 'content-type': 'text/html', 'content-length': '5000' } })),
  ]) {
    const { report, writes } = await run(['a'], fetcher as typeof fetch, { extract })
    assertEquals([report.too_large, report.items_failed, report.verified], [1, 1, 0])
    assertEquals(writes.a.link_health, 'ok')
    assertEquals('last_verified_at' in writes.a, false)
  }
  assertEquals(extracted, 0)
})

Deno.test('a failed database write is a failure and claims nothing', async () => {
  const { report } = await run(['a', 'b'], () => Promise.resolve(page('<html>')), {
    write: (id: string) => Promise.resolve(id === 'a' ? 'statement timeout' : null),
  })
  assertEquals([report.write_failed, report.items_failed, report.items_succeeded, report.desc_filled, report.verified], [1, 1, 1, 1, 1])
  assertEquals(report.errors, ['a: statement timeout'])
})

Deno.test('the run stops at its HTML budget and leaves the rest untouched', async () => {
  const { report, writes } = await run(['a', 'b', 'c', 'd'], () => Promise.resolve(page('x'.repeat(900))))
  assertEquals([report.items_processed, report.items_deferred, report.stopped_by], [2, 2, 'html_budget'])
  assertEquals(Object.keys(writes), ['a', 'b'])
})

Deno.test('the run stops at its time budget', async () => {
  let clock = 0
  const { report } = await run(['a', 'b', 'c'], () => { clock += 59_990; return Promise.resolve(page('<html>')) }, { now: () => clock })
  assertEquals([report.items_processed, report.stopped_by], [1, 'time'])
})

Deno.test('a page without a product is checked but not verified; a dead one is retired', async () => {
  const none = { ...product, description: null, images: [], hasProductSchema: false }
  const plain = await run(['a'], () => Promise.resolve(page('<html>')), { extract: () => none })
  assertEquals([plain.report.no_gain, plain.report.verified, 'last_verified_at' in plain.writes.a], [1, 0, false])
  const gone = await run(['a'], () => Promise.resolve(page('<html>')), { extract: () => ({ ...none, notFound: true }) })
  assertEquals([gone.report.dead, gone.writes.a.status, 'last_verified_at' in gone.writes.a], [1, 'inactive', false])
  const http = await run(['a'], () => Promise.resolve(page('', { status: 404 })))
  assertEquals([http.report.dead, http.report.items_succeeded, http.writes.a.status], [1, 1, 'inactive'])
})
