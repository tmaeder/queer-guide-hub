import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { runLegacyReclassify } from './reclassify.ts'
import { PUBLIC_MARKETPLACE_SOURCES } from '../_shared/jev-pipeline-judgments.ts'

type Call = { fn: string; args: Record<string, unknown> }

function fakeDb(rows: Record<string, unknown>[], recordResult: unknown = true) {
  const calls: Call[] = []
  const db = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args })
      if (fn === 'marketplace_relevance_reclassify_candidates') return Promise.resolve({ data: rows, error: null })
      if (fn === 'record_marketplace_relevance_reclassify') return Promise.resolve({ data: recordResult, error: null })
      return Promise.resolve({ data: null, error: { message: `unexpected ${fn}` } })
    },
  }
  return { db: db as unknown as Parameters<typeof runLegacyReclassify>[0], calls }
}

const base = { maxJev: 10, dryRun: false, threshold: 0.5, aggregatorThreshold: 0.6, aggregatorSources: [], apiKey: 'x', deadlineMs: Date.now() + 60000 }
const row = (over: Record<string, unknown>) => ({
  id: '00000000-0000-4000-8000-000000000001', entity_type: 'marketplace', source_name: 'fetchshop',
  raw_data: { title: 'A product', description: 'x'.repeat(80) }, normalized_data: {}, updated_at: '2026-12-18T00:00:00Z', ...over,
})

Deno.test('passes the ids and only the sources Jev may see to the candidates RPC', async () => {
  const { db, calls } = fakeDb([])
  const res = await runLegacyReclassify(db, { ...base, ids: ['a', 'b'] })
  assertEquals(calls[0].fn, 'marketplace_relevance_reclassify_candidates')
  assertEquals(calls[0].args.p_ids, ['a', 'b'])
  assertEquals(calls[0].args.p_source_names, [...PUBLIC_MARKETPLACE_SOURCES])
  assertEquals(res.body.items_total, 0)
})

Deno.test('a row without usable public text is marked skipped with its reason, never sent to Jev', async () => {
  const { db, calls } = fakeDb([row({ raw_data: { title: 'A product', description: 'short' } })])
  const res = await runLegacyReclassify(db, { ...base, ids: ['a'] })
  const rec = calls.find(c => c.fn === 'record_marketplace_relevance_reclassify')
  assertEquals(rec?.args.p_decision, 'skip')
  assertEquals((rec?.args.p_classification as Record<string, unknown>).reason, 'missing_original_text')
  assertEquals(res.body.skipped, 1)
  assertEquals(res.body.jev_used, 0)
})

Deno.test('an unauthorized source is skipped as not authorized', async () => {
  const { db, calls } = fakeDb([row({ source_name: 'cherrykitten' })])
  await runLegacyReclassify(db, { ...base, ids: ['a'] })
  const rec = calls.find(c => c.fn === 'record_marketplace_relevance_reclassify')
  assertEquals((rec?.args.p_classification as Record<string, unknown>).reason, 'source_not_authorized')
})

Deno.test('the Jev cap stops calls without recording anything', async () => {
  const { db, calls } = fakeDb([row({})])
  const res = await runLegacyReclassify(db, { ...base, maxJev: 0, ids: ['a'] })
  assertEquals(res.body.cap_skipped, 1)
  assertEquals(calls.filter(c => c.fn === 'record_marketplace_relevance_reclassify').length, 0)
})

Deno.test('a dry run records nothing', async () => {
  const { db, calls } = fakeDb([row({ raw_data: {} })])
  const res = await runLegacyReclassify(db, { ...base, dryRun: true, ids: ['a'] })
  assertEquals(res.body.skipped, 1)
  assertEquals(calls.filter(c => c.fn === 'record_marketplace_relevance_reclassify').length, 0)
})

Deno.test('a row that changed underneath is counted stale', async () => {
  const { db } = fakeDb([row({ raw_data: {} })], false)
  const res = await runLegacyReclassify(db, { ...base, ids: ['a'] })
  assertEquals(res.body.stale, 1)
  assertEquals(res.body.skipped, 0)
})

Deno.test('past the deadline nothing more is examined', async () => {
  const { db, calls } = fakeDb([row({}), row({})])
  const res = await runLegacyReclassify(db, { ...base, deadlineMs: 0, ids: ['a'] })
  assertEquals(res.body.deferred, 2)
  assertEquals(calls.length, 1)
})
