import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { canonicalArticleNamesPerson, canonicalWikipediaEligible, discoverCanonicalWikipedia } from './personality-canonical-wikipedia.ts'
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

Deno.test('canonical source: terminal stage/legal alias accepted with both whole names and known year in lead', async () => {
  const name = 'Woodkid (Yoann Lemoine)'
  const lead = 'Yoann Lemoine (born 1983), known professionally as Woodkid, is a musician.'
  assert(canonicalArticleNamesPerson(lead, name, '1983-03-16'))
  assert(canonicalArticleNamesPerson('Cari Fletcher (born 1994), known as FLETCHER, is a musician.', 'FLETCHER (Cari Fletcher)', '1994-03-19'))
  const f = mockFetch(json(entity()), json(article({ extract: lead })))
  const result = await discoverCanonicalWikipedia({ ...candidate, name, birth_date: '1983-03-16' }, f.fetcher)
  assertEquals(result?.text, lead)
})
Deno.test('canonical source: missing or wrong year, absent alias, namesake substring and incidental mentions fail closed', () => {
  const name = 'Woodkid (Yoann Lemoine)'
  const lead = 'Yoann Lemoine (born 1983), known professionally as Woodkid, is a musician.'
  assert(!canonicalArticleNamesPerson(lead, name, null))
  assert(!canonicalArticleNamesPerson(lead, name, '1984-03-16'))
  assert(!canonicalArticleNamesPerson('Yoann Lemoine (born 1983) is a musician.', name, '1983-03-16'))
  assert(!canonicalArticleNamesPerson('Yoann Lemoine Jr (born 1983) and Superwoodkid are musicians.', name, '1983-03-16'))
  assert(!canonicalArticleNamesPerson('Yoann Lemoinette (born 1983), known as Woodkid.', name, '1983-03-16'))
  assert(!canonicalArticleNamesPerson('Yoann Lemoine (born 1983). ' + 'z'.repeat(1100) + ' Woodkid', name, '1983-03-16'))
  assert(!canonicalArticleNamesPerson('The Woodkids were formed in 1983.', 'Woodkid', '1983-03-16'))
  assert(!canonicalArticleNamesPerson('Mária Nováková is a musician.', 'Mária Novák', null))
  assert(canonicalArticleNamesPerson('Mária Novák (born 1983) was a musician.', 'Mária Novák', '1983-01-01'))
})
Deno.test('canonical source: occupational and other vague parentheticals do not act as aliases', () => {
  for (const name of ['Exact Name (musician)', 'Exact Name (British singer)', 'Exact Name (DJ)', 'Exact Name (actor)']) {
    assert(!canonicalArticleNamesPerson('Exact Name (born 1970) is a British singer, musician, DJ and actor.', name, '1970-01-01'))
  }
  assert(canonicalArticleNamesPerson('Exact Name (musician) was born in 1970.', 'Exact Name (musician)', '1970-01-01'))
  assert(!canonicalArticleNamesPerson('Exact Name was born in 1970 and a colleague called Bee performed.', 'Exact Name (Bee)', null))
})

Deno.test('canonical source: UTF-8 titles and names retain exact encoding, malformed bytes fail closed', async () => {
  const unicode = 'Mária Novák'
  const f = mockFetch(
    json(entity({ sitelinks: { enwiki: { site: 'enwiki', title: unicode } } })),
    json(article({ title: unicode, extract: 'Mária Novák (born 1970) is a musician.' })),
  )
  const result = await discoverCanonicalWikipedia({ ...candidate, name: unicode }, f.fetcher)
  assertEquals(result?.url, 'https://en.wikipedia.org/wiki/M%C3%A1ria_Nov%C3%A1k')
  assertEquals(f.calls[1].url.searchParams.get('titles'), unicode)
  const invalid = mockFetch(new Response(new Uint8Array([0xff, 0xfe]), {
    headers: { 'Content-Type': 'application/json' },
  }))
  assertEquals(await discoverCanonicalWikipedia(candidate, invalid.fetcher), null)
  assertEquals(invalid.calls.length, 1)
})
Deno.test('canonical source: rejects every ASCII C0 and DEL in a sitelink before the article request', async () => {
  for (const code of [...Array.from({ length: 32 }, (_, index) => index), 0x7f]) {
    const invalid = 'Exact' + String.fromCharCode(code) + 'Artist'
    const f = mockFetch(json(entity({ sitelinks: { enwiki: { site: 'enwiki', title: invalid } } })))
    assertEquals(await discoverCanonicalWikipedia(candidate, f.fetcher), null)
    assertEquals(f.calls.length, 1)
  }
})

Deno.test('canonical source: preserves printable ASCII, non-ASCII and astral title characters', async () => {
  for (const valid of ['Exact Artist ~', 'Mária Novák', 'Exact Artist \u0080', 'Exact Artist 𐐀']) {
    const f = mockFetch(
      json(entity({ sitelinks: { enwiki: { site: 'enwiki', title: valid } } })),
      json(article({ title: valid })),
    )
    const result = await discoverCanonicalWikipedia(candidate, f.fetcher)
    assertEquals(result?.title, valid)
    assertEquals(result?.url, 'https://en.wikipedia.org/wiki/' + encodeURIComponent(valid.replace(/ /g, '_')))
    assertEquals(f.calls[1].url.searchParams.get('titles'), valid)
  }
})

Deno.test('canonical source: rejects redirected Wikidata entity even if payload has expected identity', async () => {
  const f = mockFetch(json({ ...entity(), redirects: [{ from: 'Q123', to: 'Q999' }] }))
  assertEquals(await discoverCanonicalWikipedia(candidate, f.fetcher), null)
  assertEquals(f.calls.length, 1)
})

const longLead = 'Exact Artist (born 1970) is a musician. ' + 'neutral career detail '.repeat(760)
const privateLife = 'Exact Artist publicly described being queer in a recorded interview. The account explains the public statement.'
const laterInterview = 'Exact Artist described an explicitly LGBTQ+ cultural project in a subsequent public interview.'

Deno.test('canonical source: long article retains exact later personal-life paragraphs without expanding the prompt', async () => {
  const extract = longLead + '\n\n== Personal life ==\n' + privateLife + '\n' + laterInterview + '\n\n== References ==\nUnrelated bibliography'
  const f = mockFetch(json(entity()), json(article({ extract })))
  const result = await discoverCanonicalWikipedia(candidate, f.fetcher)
  assert(result)
  assertEquals(result.text.length, 14_000)
  assertEquals(result.evidenceSegments?.length, 3)
  const spans = result.evidenceSegments!
  assert(spans.every(span => extract.includes(span)))
  assert(spans[0].startsWith('Exact Artist (born 1970)'))
  assertEquals(spans[1], privateLife)
  assertEquals(spans[2], laterInterview)
  assert(groundingVerdict('lgbti_details', ['Exact Artist publicly described being queer in a recorded interview.'], spans).ok)
  assert(groundingVerdict('lgbti_connection', ['Exact Artist described an explicitly LGBTQ+ cultural project'], spans).ok)
  assert(!groundingVerdict('lgbti_connection', ['Exact Artist (born 1970) is a musician.'], spans).ok)
  assert(!groundingVerdict('lgbti_details', [spans[0].slice(-25) + ' ' + privateLife.slice(0, 35)], spans).ok)
  assert(!groundingVerdict('lgbti_details', ['public statement. Exact Artist described an explicitly LGBTQ+ cultural project'], spans).ok)
  assert(!groundingVerdict('description', ['Article text omitted; do not quote across excerpts.'], spans).ok)
  assertEquals(f.calls.length, 2)
})

Deno.test('canonical source: same exact lead aliases and year corroborate later alias wording', async () => {
  const syntheticLead = 'Jordan Example (born 1983), professionally known as Examplekid, is a musician. ' + 'career detail '.repeat(1200)
  const quote = 'Examplekid described being queer in a public interview.'
  const extract = syntheticLead + '\n== Personal life ==\n' + quote
  const alias = { ...candidate, name: 'Examplekid (Jordan Example)', birth_date: '1983-03-16' }
  const result = await discoverCanonicalWikipedia(alias, mockFetch(json(entity()), json(article({ extract }))).fetcher)
  assert(result?.evidenceSegments)
  assert(groundingVerdict('lgbti_details', [quote], result.evidenceSegments).ok)
  for (const bad of [
    { ...alias, birth_date: '1984-03-16' },
    { ...alias, name: 'Othername (Jordan Example)' },
    { ...alias, sources: [{ slug: 'wikidata', decision: 'hold', identity_match: 'exact' }] },
  ]) {
    assertEquals(await discoverCanonicalWikipedia(bad, mockFetch(json(entity()), json(article({ extract }))).fetcher), null)
  }
  assertEquals(await discoverCanonicalWikipedia(alias, mockFetch(json(entity()), json(article({ extract, pageprops: { wikibase_item: 'Q999' } }))).fetcher), null)
})

for (const [i, tail] of [
  '\n== References ==\nExact Artist publicly described being queer in an unrelated citation.',
  '\n== Discography ==\nExact Artist publicly described being queer in a recording title.',
  '\n== References ==\n=== Personal life ===\nExact Artist publicly described being queer in a nested reference.',
  '\n== Personal life ==\nExact Artist attended the festival. Another Artist publicly described being queer.',
  '\n== Personal life ==\nExact Artistette publicly described being queer.',
  '\n== Personal life ==\nExact Artist worked on a transfer project.',
  '\n== Personal life ==\nExact Artist publicly described being queer. ' + 'x'.repeat(4000),
].entries()) {
  Deno.test(`canonical source: later irrelevant, ambiguous or oversized paragraph ${i} is not selected`, async () => {
    const extract = longLead + tail
    const result = await discoverCanonicalWikipedia(candidate, mockFetch(json(entity()), json(article({ extract }))).fetcher)
    assert(result)
    assertEquals(result.evidenceSegments, undefined)
    assertEquals(result.text, extract.slice(0, 14_000))
  })
}

Deno.test('canonical source: retains the old full prefix whenever an explicit term already occurs', async () => {
  const extract = 'Exact Artist born 1970 is a queer musician. ' + longLead + '\n== Personal life ==\n' + privateLife
  const result = await discoverCanonicalWikipedia(candidate, mockFetch(json(entity()), json(article({ extract }))).fetcher)
  assert(result)
  assertEquals(result.evidenceSegments, undefined)
  assertEquals(result.text, extract.slice(0, 14_000))
})
