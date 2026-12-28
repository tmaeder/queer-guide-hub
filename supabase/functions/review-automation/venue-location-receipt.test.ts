import { assertEquals } from 'jsr:@std/assert'
import { recoverVenueLocationReceipt } from './venue-location-receipt.ts'
import type { Context } from './policy.ts'
const id = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0')
const receipt = { version: 1, venue_id: id(1), review_id: id(2), review_evidence: 'a'.repeat(32),
  record_updated_at: '2026-12-20T00:00:00Z', receipt_id: id(3), payload_hash: 'b'.repeat(64),
  source_slug: 'spartacus', source_entity_id: '123',
  source_url: 'https://spartacus.gayguide.travel/goingout/de/verified-city/123_Cinema',
  name: 'Example Cinema', city: 'Verified City', address: 'Public Street 5', captured_at: '2026-12-19T00:00:00Z' }
const context = {
  item: { id: id(2), queue_type: 'general-review', title: 'Synthetic review', meta: { review_type: 'city_link_conflict',
    details: { reason: 'distant city', restricted: false, hard_blocker: true, evidence: receipt.review_evidence } } },
  record: { id: id(1), name: receipt.name, seo_indexable: true, review_status: 'approved', category: 'bar' },
  proposal: null, related: { location: { city: 'Wrong City' }, venue_location_receipt: receipt },
  candidates: [{ id: 'recheck', action: 'recheck', payload: {}, explanation: 'Recheck only' }],
  urls: ['https://untrusted.example/other'], research: null, input_hash: 'hash',
} satisfies Context & { item: Context['item'] & { id: string } }
const html = '<p>Example Cinema</p><p>Verified City</p><p>Public Street 5</p>' +
  '<p>Public cinema listing with visitor details and venue address. </p>'.repeat(6)
Deno.test('exact receipt reads its detail only and treats location as disputed', async () => {
  const calls: string[] = []
  const fetcher = ((input: URL) => { calls.push(input.href); return Promise.resolve(new Response(html, { headers: { 'Content-Type':'text/html' } })) }) as typeof fetch
  const result = await recoverVenueLocationReceipt(context, fetcher)
  assertEquals(calls, [receipt.source_url])
  assertEquals(result.attempted, 1)
  assertEquals(result.evidence.length, 1)
  const evidence = JSON.parse(result.evidence[0].text)
  assertEquals(evidence.archived_city, 'Verified City')
  assertEquals(evidence.receipt_id, receipt.receipt_id)
})
Deno.test('wrong identity, protected case, stale evidence and generic URL never fetch', async () => {
  let calls = 0
  const fetcher = (() => { calls++; return Promise.resolve(new Response(html)) }) as typeof fetch
  const withReceipt = (change: object) => ({ ...context, related: { ...context.related, venue_location_receipt: { ...receipt, ...change } } })
  const badContexts: Context[] = [
    withReceipt({ source_slug: 'unknown' }), withReceipt({ source_entity_id: '456' }), withReceipt({ venue_id: id(4) }),
    withReceipt({ review_id: id(5) }), withReceipt({ review_evidence: 'c'.repeat(32) }), withReceipt({ payload_hash:'bad' }),
    withReceipt({ source_url: 'https://spartacus.gayguide.travel/' }), withReceipt({ source_url: receipt.source_url+'?secret=private' }),
    { ...context, related: {} }, { ...context, blocker: 'protected_review' },
    { ...context, record: { ...context.record, seo_indexable:false } },
    { ...context, item: { ...context.item, meta: { ...context.item.meta, details: { ...context.item.meta.details, restricted:true } } } },
    { ...context, item: { ...context.item, meta: { ...context.item.meta, details: { ...context.item.meta.details, member_ids:[id(6)] } } } },
    { ...context, candidates: [{id:'approve',action:'approve',payload:{},explanation:'Not allowed'}] },
  ]
  for (const c of badContexts) assertEquals(await recoverVenueLocationReceipt(c, fetcher), {evidence:[],errors:[],attempted:0})
  assertEquals(calls,0)
})
Deno.test('cross-identity redirects and mismatched public detail cannot become evidence', async () => {
  let calls = 0
  const redirect = (() => { calls++; return Promise.resolve(new Response(null,{status:302,headers:{Location:'https://spartacus.gayguide.travel/goingout/de/other/456_Cinema'}})) }) as typeof fetch
  assertEquals((await recoverVenueLocationReceipt(context, redirect)).evidence, [])
  assertEquals(calls,1)
  const different = (() => Promise.resolve(new Response(html.replace('Example Cinema','Other Cinema'),{headers:{'Content-Type':'text/html'}}))) as typeof fetch
  assertEquals((await recoverVenueLocationReceipt(context, different)).evidence, [])
})
