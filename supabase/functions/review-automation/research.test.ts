import test from 'node:test'
import assert from 'node:assert/strict'
import { descriptionTranslationEvidence, recoverSources, sourceCandidates } from './research.ts'
import type { Context } from './policy.ts'

const context: Context = { item: { queue_type: 'event-quality', title: 'Example' }, record: null, proposal: null, related: {}, research: null, candidates: [], urls: [], input_hash: 'synthetic' }
const page = () => new Response('Publisher programme and exact venue address. '.repeat(10), { headers: { 'content-type': 'text/html' } })
function translationContext(): Context {
  const original = 'Exampletown is a city beside a lake in Switzerland, north of the railway station.'
  const translation = 'Exampletown ist eine Stadt an einem See in der Schweiz, nördlich des Bahnhofs.'
  const source = { version: 1, policy: 'description_fidelity:v1', suggestion_id: 'suggestion', entity_type: 'cities', entity_id: 'city',
    locale: 'de', field: 'description', original, translation, source_hash: 'a'.repeat(32), private_metadata: 'DO_NOT_FORWARD' }
  return { ...context, item: { queue_type: 'ai-suggestions', title: 'Exampletown' },
    record: { id: 'city', description: original, seo_indexable: true, shell_status: 'real', duplicate_of_id: null },
    proposal: { id: 'suggestion', entity_type: 'cities', entity_id: 'city', status: 'pending', suggestion_type: 'translation', locale: 'de',
      current_value: { value: original }, proposed_value: { field: 'description', value: translation } },
    related: { translation_source: source }, candidates: [
      { id: 'reject', action: 'reject', payload: {}, explanation: 'Reject altered meaning' },
      { id: 'approve_translation', action: 'approve', payload: { translation_policy: 'description_fidelity:v1', source_hash: source.source_hash, locale: 'de' }, explanation: 'Apply faithful translation only' },
    ] }
}

test('public description is evidence only for translation fidelity, without a network request', async () => {
  const result = await recoverSources(translationContext(), async () => { throw new Error('Translation must not fetch an unrelated URL') })
  assert.equal(result.attempted, 0); assert.equal(result.evidence.length, 1)
  assert.equal(result.evidence[0].kind, 'translation_source')
  const text = JSON.parse(result.evidence[0].text)
  assert.match(text.scope, /No underlying facts are independently verified/)
  assert.equal(text.locale, 'de'); assert.match(text.original, /Switzerland/)
  assert.doesNotMatch(result.evidence[0].text, /DO_NOT_FORWARD/)
})

test('translation evidence refuses stale, private, mismatched, oversized and unqualified contexts', () => {
  const patches: Array<(c: Context) => void> = [
    c => { c.blocker = 'protected_review' },
    c => { c.item.queue_type = 'tag-enrichment' },
    c => { c.related = {} },
    c => { c.record!.id = 'another-city' },
    c => { c.record!.description = 'Edited English text' },
    c => { c.record!.seo_indexable = false },
    c => { c.record!.shell_status = 'placeholder' },
    c => { c.record!.duplicate_of_id = 'canonical-city' },
    c => { c.proposal!.status = 'rejected' },
    c => { c.proposal!.entity_type = 'personalities' },
    c => { c.proposal!.current_value = { value: 'Stale snapshot' } },
    c => { c.proposal!.proposed_value = { field: 'safety_notes', value: 'New claim' } },
    c => { (c.related.translation_source as Record<string, unknown>).locale = 'en' },
    c => { (c.related.translation_source as Record<string, unknown>).translation = 'x'.repeat(18001) },
    c => { c.candidates[1].payload.source_hash = 'wrong-hash' },
    c => { c.candidates[1].payload.locale = 'fr' },
    c => { c.candidates.push({ id: 'another-action', action: 'approve', payload: {}, explanation: 'Unsafe unrelated action' }) },
  ]
  for (const patch of patches) { const c = translationContext(); patch(c); assert.equal(descriptionTranslationEvidence(c), null) }
})

test('recovers explicit publisher, staging, canonical and prior-research URLs without guessing from prose', () => {
  for (const patch of [
    { related: { publisher_sources: [{ source_url: 'https://example.org/event' }] } },
    { proposal: { source_content: { normalized: { website: 'https://example.org/event' }, enriched: null } } },
    { proposal: { source_content: { normalized: { urls: ['https://example.org/event'] }, enriched: null } } },
    { related: { venue_candidates: [{ website: 'https://example.org/event' }] } },
    { research: { candidates: [{ source_url: 'https://example.org/event' }] } },
    { record: { website: 'https://example.org/event' } },
    { record: { ticket_url: 'https://example.org/event' } },
  ]) assert.deepEqual(sourceCandidates({ ...context, ...patch }), ['https://example.org/event'])
  assert.deepEqual(sourceCandidates({ ...context, record: { description: 'Use https://example.org/event', name: 'example.org' } }), [])
})

test('reads larger publisher pages completely but retains bounded evidence and rejects oversized bodies', async () => {
  const html = '<html><head><script>' + 'x'.repeat(600000) + '</script></head><body><main>' +
    'Official venue address and programme. '.repeat(1000) + '</main></body></html>'
  const readable = await recoverSources({ ...context, record: { ticket_url: 'https://publisher.example/event' } },
    async () => new Response(html, { headers: { 'content-type': 'text/html' } }))
  assert.equal(readable.evidence.length, 1)
  assert.ok(readable.evidence[0].text.startsWith('Official venue address'))
  assert.ok(readable.evidence[0].text.length <= 18000)
  const oversized = await recoverSources({ ...context, urls: ['https://publisher.example/huge'] },
    async () => new Response('x'.repeat(2097153), { headers: { 'content-type': 'text/html' } }))
  assert.deepEqual(oversized.evidence, [])
  assert.deepEqual(oversized.errors, ['Source exceeds 2 MiB limit'])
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

test('verified category captures avoid live fetches and cannot authorize other review decisions', async () => {
  const record = { id: '00000000-0000-4000-8000-000000000001', title: 'Game evening', event_type: 'other',
    start_date: '2026-12-20T06:00:00Z', end_date: '2026-12-20T07:00:00Z', external_id: 'event/game-evening', data_source: 'outxout' }
  const capture = { version: 1, event_id: record.id, title: record.title, start_date: record.start_date, end_date: record.end_date, country: 'US',
    source_url: 'https://outxout.com/event/game-evening', retrieved_at: '2026-11-28T10:00:00Z',
    payload_hash: 'a'.repeat(64), description: 'Join the board game evening for tabletop games and conversation.' }
  const c: Context = { ...context, item: { queue_type: 'event-quality', title: record.title, meta: { issue_code: 'CATEGORY_UNRESOLVED' } },
    record, candidates: [{ id: 'category_social', action: 'approve', payload: { event_type: 'social' }, explanation: 'Social gathering' }],
    related: { category_source: capture } }
  const found = await recoverSources(c, async () => { throw new Error('No live fetch for verified archive') })
  assert.equal(found.attempted, 0)
  assert.equal(found.evidence[0].kind, 'captured_publisher')
  assert.equal(JSON.parse(found.evidence[0].text).capture_sha256, capture.payload_hash)
  assert.match(found.evidence[0].text, /Archived publisher occurrence/)
  assert.match(found.evidence[0].text, /Does not verify current operation/)
  for (const patch of [
    { item: { ...c.item, queue_type: 'liveness' } },
    { item: { ...c.item, meta: { issue_code: 'CURRENT_URL_MISSING' } } },
    { related: { category_source: { ...capture, event_id: 'wrong' } } },
    { related: { category_source: { ...capture, start_date: '2027-12-20T06:00:00Z' } } },
    { related: { category_source: { ...capture, end_date: '2027-12-20T07:00:00Z' } } },
    { related: { category_source: { ...capture, country: { private: 'DO_NOT_EXPORT' } } } },
    { related: { category_source: { ...capture, source_url: 'https://outxout.com/event/wrong' } } },
    { related: { category_source: { ...capture, source_url: 'https://untrusted.example/event/game-evening' } } },
    { related: { category_source: { ...capture, description: 'x'.repeat(18001) } } },
    { record: { ...record, event_type: 'social' } },
    { blocker: 'protected_review_context' },
    { candidates: [{ id: 'approve', action: 'approve' as const, payload: {}, explanation: 'Unsafe broad action' }] },
  ]) {
    const rejected = await recoverSources({ ...c, ...patch }, async () => { throw new Error('Unavailable live source') })
    assert.equal(rejected.evidence.length, 0)
  }
})
