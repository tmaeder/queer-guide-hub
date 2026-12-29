import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { canonicalWikipediaEligible, discoverCanonicalWikipedia } from './personality-canonical-wikipedia.ts'
import { groundingVerdict } from './personality-grounding.ts'

const QID = 'Q123'
const title = 'Exact Artist'
const candidate = { wikidata_qid: QID, name: title, birth_date: '1970-01-01', sources: [] }
const entity = (overrides = {}) => ({
  entities: { [QID]: {
    id: QID, type: 'item',
    sitelinks: { enwiki: { site: 'enwiki', title } },
    claims: { P31: [{ rank: 'normal', mainsnak: { snaktype: 'value', datavalue: { type: 'wikibase-entityid', value: { id: 'Q5' } } } }] },
    ...overrides,
  } },
})
const article = (overrides = {}) => ({ query: { pages: [{
  ns: 0, title, pageid: 1, pageprops: { wikibase_item: QID },
  extract: 'Exact Artist (born 1970) is a musician. Exact Artist publicly described being queer.',
  ...overrides,
}] } })
const json = (data: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json', ...headers } })
function mockFetch(...responses: Response[]) {
  const calls: { url: URL; opts?: RequestInit }[] = []
  const fetcher = (async (input: RequestInfo | URL, opts?: RequestInit) => {
    calls.push({ url: new URL(String(input)), opts })
    const next = responses.shift()
    if (!next) throw Error('unexpected request')
    return next
  }) as typeof fetch
  return { fetcher, calls }
}

Deno.test('canonical source: exact human with no source row; fixed destinations', async () => {
  const f = mockFetch(json(entity()), json(article()))
  const result = await discoverCanonicalWikipedia(candidate, f.fetcher)
  assertEquals(result?.url, 'https://en.wikipedia.org/wiki/Exact_Artist')
  assertEquals(result?.title, title)
  assertEquals(f.calls.map(c => c.url.origin), ['https://www.wikidata.org', 'https://en.wikipedia.org'])
  assert(f.calls.every(c => c.url.pathname === '/w/api.php' && c.opts?.redirect === 'error' && c.opts?.signal))
  assertEquals(f.calls[0].url.searchParams.get('ids'), QID)
  assertEquals(f.calls[1].url.searchParams.get('titles'), title)
  assert(!f.calls[1].url.searchParams.has('redirects'))
  assert(groundingVerdict('lgbti_details', ['Exact Artist publicly described being queer.'], result!.text).ok)
})

for (const [index, id] of ['Q0', 'Q01', 'Q123|Q5', 'Q123&redirects=1', 'https://malicious.invalid', '', null].entries()) {
  Deno.test(`canonical source: malformed QID fixture ${index}`, async () => {
    const f = mockFetch()
    assertEquals(await discoverCanonicalWikipedia({ ...candidate, wikidata_qid: id }, f.fetcher), null)
    assertEquals(f.calls.length, 0)
  })
}
Deno.test('canonical source: respects hold and non-exact source identity', async () => {
  const f = mockFetch()
  for (const row of [
    { slug: 'wikipedia', decision: 'hold', identity_match: 'exact' },
    { slug: 'wikidata', decision: null, identity_match: 'ambiguous' },
    { slug: 'other', decision: 'hold', identity_match: null },
  ]) {
    assert(!canonicalWikipediaEligible({ ...candidate, sources: [row] }))
    assertEquals(await discoverCanonicalWikipedia({ ...candidate, sources: [row] }, f.fetcher), null)
  }
  assertEquals(f.calls.length, 0)
})
for (const [index, bad] of [
  { id: 'Q999' },
  { type: 'property' },
  { missing: '' },
  { claims: {} },
  { claims: { P31: [{ rank: 'deprecated', mainsnak: { snaktype: 'value', datavalue: { type: 'wikibase-entityid', value: { id: 'Q5' } } } }] } },
  { claims: { P31: [{ mainsnak: { snaktype: 'value', datavalue: { type: 'wikibase-entityid', value: { id: 'Q215380' } } } }] } },
  { sitelinks: {} },
  { sitelinks: { enwiki: { site: 'frwiki', title } } },
].entries()) {
  Deno.test(`canonical source: wrong, missing or non-human entity fixture ${index}`, async () => {
    const f = mockFetch(json(entity(bad)))
    assertEquals(await discoverCanonicalWikipedia(candidate, f.fetcher), null)
    assertEquals(f.calls.length, 1)
  })
}
for (const [index, bad] of [
  { pageprops: { wikibase_item: 'Q999' } },
  { title: 'Different Artist' },
  { ns: 14 },
  { missing: true },
  { invalid: true },
  { extract: 'Someone else born 1970 is queer.' },
  { extract: 'Exact Artist born 1980 is a musician.' },
  { extract: '' },
].entries()) {
  Deno.test(`canonical source: wrong article fixture ${index}`, async () => {
    const f = mockFetch(json(entity()), json(article(bad)))
    assertEquals(await discoverCanonicalWikipedia(candidate, f.fetcher), null)
  })
}
Deno.test('canonical source: invalid status, content type, JSON or size', async () => {
  const huge = 'x'.repeat(1_000_001)
  for (const response of [
    new Response(null, { status: 302, headers: { Location: 'https://example.invalid/' } }),
    json(entity(), { 'Content-Length': '1000001' }),
    new Response(huge, { headers: { 'Content-Type': 'application/json' } }),
    new Response('not JSON', { headers: { 'Content-Type': 'text/html' } }),
    new Response('broken', { headers: { 'Content-Type': 'application/json' } }),
  ]) {
    const f = mockFetch(response)
    assertEquals(await discoverCanonicalWikipedia(candidate, f.fetcher), null)
    assertEquals(f.calls.length, 1)
  }
})
Deno.test('canonical source: refuses MediaWiki redirects and multiple pages', async () => {
  for (const bad of [
    { query: { ...article().query, redirects: [{ from: title, to: title }] } },
    { query: { pages: [...article().query.pages, ...article().query.pages] } },
  ]) {
    const f = mockFetch(json(entity()), json(bad))
    assertEquals(await discoverCanonicalWikipedia(candidate, f.fetcher), null)
  }
})
Deno.test('canonical source: QID or categories are never evidence', async () => {
  const f = mockFetch(json(entity()), json(article({ extract: 'Exact Artist born 1970 is a musician.' })))
  const result = await discoverCanonicalWikipedia(candidate, f.fetcher)
  assert(result)
  assert(!groundingVerdict('lgbti_connection', ['Exact Artist is openly gay'], result.text).ok)
  assert(!groundingVerdict('lgbti_connection', ['Exact Artist born 1970 is a musician.'], result.text).ok)
})
Deno.test('canonical source: bounded extract', async () => {
  const f = mockFetch(json(entity()), json(article({ extract: 'Exact Artist born 1970. ' + 'x'.repeat(15_000) })))
  assertEquals((await discoverCanonicalWikipedia(candidate, f.fetcher))?.text.length, 14_000)
})
