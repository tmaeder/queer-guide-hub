import test from 'node:test'
import assert from 'node:assert/strict'
import { recoverSources, sourceCandidates } from './research.ts'
import type { Context } from './policy.ts'

const context: Context = { item: { queue_type: 'event-quality', title: 'Example' }, record: null, proposal: null, related: {}, research: null, candidates: [], urls: [], input_hash: 'synthetic' }
const page = () => new Response('Publisher programme and exact venue address. '.repeat(10), { headers: { 'content-type': 'text/html' } })

test('recovers explicit publisher, staging, canonical and prior-research URLs without guessing from prose', () => {
  for (const patch of [
    { related: { publisher_sources: [{ source_url: 'https://example.org/event' }] } },
    { proposal: { source_content: { normalized: { website: 'https://example.org/event' }, enriched: null } } },
    { proposal: { source_content: { normalized: { urls: ['https://example.org/event'] }, enriched: null } } },
    { related: { venue_candidates: [{ website: 'https://example.org/event' }] } },
    { research: { candidates: [{ source_url: 'https://example.org/event' }] } },
    { record: { website: 'https://example.org/event' } },
  ]) assert.deepEqual(sourceCandidates({ ...context, ...patch }), ['https://example.org/event'])
  assert.deepEqual(sourceCandidates({ ...context, record: { description: 'Use https://example.org/event', name: 'example.org' } }), [])
})

test('normalized source URL arrays retain existing attempt bounds and reject nested metadata', async () => {
  const urls = sourceCandidates({ ...context, proposal: { source_content: { normalized: {
    urls: ['http://example.org/unsafe?token=private', 'https://localhost', { url: 'https://example.org/DO_NOT_FETCH' }, 'https://example.org/canonical', 'https://example.org/over-array-limit'],
    arbitrary_metadata: 'DO_NOT_EXPORT',
  } } } })
  assert.deepEqual(urls, ['https://example.org/canonical'])
  const result = await recoverSources({ ...context, proposal: { source_content: { normalized: { urls: ['https://example.org/canonical'] } } } }, async () => page())
  assert.equal(result.attempted, 1); assert.equal(result.evidence[0].url, 'https://example.org/canonical')
})

test('recovers a projected official city website with the same destination and request limits', async () => {
  const calls: string[] = []
  const result = await recoverSources({ ...context, record: { official_website: 'https://municipality.example/contact#details' } }, async url => {
    calls.push(String(url)); return page()
  })
  assert.deepEqual(calls, ['https://municipality.example/contact'])
  assert.equal(result.attempted, 1)
  assert.equal(result.evidence[0].url, 'https://municipality.example/contact')
  for (const official_website of ['http://municipality.example:8080', 'https://localhost', 'https://municipality.example/?token=private']) {
    assert.deepEqual(sourceCandidates({ ...context, record: { official_website } }), [])
  }
  assert.deepEqual(sourceCandidates({ ...context, record: { official_website: 'https://municipality.example/' },
    urls: ['one','two','three','four'].map(n => `https://example.org/${n}`) }),
    ['one','two','three','four'].map(n => `https://example.org/${n}`))
})
test('exact normalized source URL precedes stale detector alternatives without expanding the fetch budget', async () => {
  const calls: string[] = []
  const result = await recoverSources({ ...context, urls: ['one','two','three','four'].map(n => `https://example.org/${n}`),
    proposal: { source_content: { normalized: { urls: ['https://example.org/article'] } } } }, async url => {
    calls.push(String(url))
    return String(url).endsWith('/article') ? page() : new Response(null, { status: 404 })
  })
  assert.equal(calls[0], 'https://example.org/article')
  assert.equal(calls.length, 4); assert.equal(result.evidence.length, 1)
})

test('deduplicates fragments, validates destinations before fetch and bounds attempts', async () => {
  const calls: string[] = []
  const result = await recoverSources({ ...context, urls: ['http://example.org:8080', 'https://localhost', 'https://reader@example.org', 'https://example.org:8443', 'https://example.org/a#one', 'https://example.org/a#two', ...['b','c','d','e'].map(x => `https://example.org/${x}`)] }, async url => {
    calls.push(String(url)); return new Response(null, { status: 404 })
  })
  assert.deepEqual(calls, ['a','b','c','d'].map(x => `https://example.org/${x}`))
  assert.equal(result.attempted, 4); assert.equal(result.errors.length, 4); assert.deepEqual(result.evidence, [])
})

test('recovers legacy HTTP sources over HTTPS without weakening destination checks', async () => {
  const calls: string[] = []
  const result = await recoverSources({ ...context, related: { duplicate: { website: 'http://example.org/venue#contact' } } }, async url => {
    calls.push(String(url)); return page()
  })
  assert.deepEqual(calls, ['https://example.org/venue'])
  assert.equal(result.evidence[0].url, 'https://example.org/venue')
  for (const website of ['http://127.0.0.1', 'http://169.254.169.254/latest', 'http://localhost', 'http://user:secret@example.org', 'http://example.org/?token=private', 'http://example.org/#access_token=private', 'http://example.org:8080']) {
    assert.deepEqual(sourceCandidates({ ...context, record: { website } }), [])
  }
  let visited = 0
  const downgrade = await recoverSources({ ...context, record: { website: 'http://example.org/' } }, async () => {
    visited++; return new Response(null, { status: 302, headers: { location: 'http://example.org/' } })
  })
  assert.equal(visited, 1); assert.equal(downgrade.errors.length, 1); assert.deepEqual(downgrade.evidence, [])
})

test('bad publisher source falls back to canonical live source; captured text is never evidence', async () => {
  const calls: string[] = []
  const result = await recoverSources({ ...context, urls: ['https://example.org/dead'], related: { venue_candidates: [{ website: 'https://example.org/live' }], publisher_sources: [{ captured: { description: 'Old source text '.repeat(30) } }] } }, async url => {
    calls.push(String(url)); return String(url).endsWith('/dead') ? new Response(null, { status: 403 }) : page()
  })
  assert.equal(result.evidence.length, 1); assert.equal(result.evidence[0].url, 'https://example.org/live')
  assert.ok(Date.parse(result.evidence[0].retrieved_at)); assert.equal(result.errors.length, 1)
  assert.deepEqual(calls, ['https://example.org/dead', 'https://example.org/live'])
  const capturedOnly = await recoverSources({ ...context, related: { captured: { description: 'Old source text '.repeat(30) } } }, async () => { throw new Error('No network expected') })
  assert.equal(capturedOnly.attempted, 0); assert.deepEqual(capturedOnly.evidence, [])
})

test('retains at most two pages and rejects unsafe redirects without visiting them', async () => {
  let calls = 0
  const result = await recoverSources({ ...context, urls: ['a','b','c','d'].map(x => `https://example.org/${x}`) }, async () => {
    calls++; return calls === 1 ? new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest' } }) : page()
  })
  assert.equal(calls, 3); assert.equal(result.evidence.length, 2); assert.equal(result.errors.length, 1)
})
