import assert from 'node:assert/strict'
import {
  bookIdentity,
  canonicalIsbn,
  conflictingBookEditions,
} from '../_shared/marketplace-book-identity.ts'
import { fillDataGaps } from '../_shared/gap-fill.ts'
import {
  combineStagingSources,
  type CombinationBatch,
  type CombinationRpcClient,
} from '../pipeline-commit/combine-sources.ts'

function batch(): CombinationBatch {
  const row = (id: string, source: string) => ({
    id, source_name: source, source_type: null,
    normalized_data: { description: 'Source-confirmed description' },
    enriched_data: {}, dedup_match_id: 'canonical',
    created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-02T00:00:00Z',
  })
  return {
    pending: [row('osm-row', 'osm'), row('website-row', 'website')],
    canonical: { canonical: { description: null } },
    history: {},
  }
}

Deno.test('restored book identity canonicalizes ISBNs and distinguishes editions', () => {
  assert.equal(canonicalIsbn('1444968939'), canonicalIsbn('978-1-4449-6893-4'))
  assert.equal(canonicalIsbn('9781444968935'), null)
  assert.equal(canonicalIsbn('ordinary-product-sku'), null)
  const first = bookIdentity({ title: 'Series Volume I', metadata: { category: 'Books' } })!
  const second = bookIdentity({ title: 'Series Volume 2', metadata: { category: 'Books' } })!
  assert.equal(conflictingBookEditions(first, second), true)
  assert.equal(bookIdentity({ title: 'Ordinary product', metadata: { category: 'Clothing' } }), null)
  assert.equal(conflictingBookEditions(first, bookIdentity({ title: 'Series' }, true)!), false)
})

Deno.test('restored gap filling preserves populated, false, zero and atomic array values', () => {
  assert.deepEqual(
    fillDataGaps(
      { name: 'Existing', enabled: false, count: 0, images: ['existing'], contact: { email: '' } },
      { name: 'Replacement', enabled: true, count: 2, images: ['new'], contact: { email: 'a@example.com' } },
    ),
    { name: 'Existing', enabled: false, count: 0, images: ['existing'], contact: { email: 'a@example.com' } },
  )
})

Deno.test('source combinations use the batched RPC contract and preserve CAS evidence', async () => {
  const input = batch()
  const before = structuredClone(input)
  const calls: Array<{ name: string; args: Record<string, unknown> }> = []
  const client: CombinationRpcClient = {
    rpc(name, args) {
      calls.push({ name, args })
      return Promise.resolve({
        data: name === 'load_source_combination_batch' ? input : { groups: 1, gated: 0, stale: 0 },
        error: null,
      })
    },
  }
  assert.deepEqual(await combineStagingSources(client, 'venues', 'run-id', 12), { groups: 1, gated: 0, stale: 0 })
  assert.deepEqual(calls[0], {
    name: 'load_source_combination_batch',
    args: { p_table: 'venues', p_pipeline_run_id: 'run-id', p_limit: 12 },
  })
  assert.equal(calls.length, 2)
  assert.equal(calls[1].name, 'apply_source_combination_batch')
  const [plan] = calls[1].args.p_groups as Array<Record<string, unknown>>
  assert.equal(plan.primary, 'osm-row')
  assert.deepEqual(plan.ids, ['osm-row', 'website-row'])
  assert.equal(plan.needs_review, false)
  assert.deepEqual(plan.expected, Object.fromEntries(input.pending.map((row) => [row.id, {
    normalized_data: row.normalized_data, enriched_data: row.enriched_data, updated_at: row.updated_at,
  }])))
  assert.deepEqual(input, before)
})

Deno.test('populated canonical data never triggers combination writes', async () => {
  const input = batch()
  input.canonical.canonical.description = 'Existing canonical description'
  const calls: string[] = []
  const client: CombinationRpcClient = {
    rpc(name) { calls.push(name); return Promise.resolve({ data: input, error: null }) },
  }
  assert.deepEqual(await combineStagingSources(client, 'venues'), { groups: 0, gated: 0 })
  assert.deepEqual(calls, ['load_source_combination_batch'])
})

Deno.test('repeated observations from one provider retain the human review gate', async () => {
  const input = batch()
  input.pending.forEach((row) => { row.source_name = 'website' })
  let plan: Record<string, unknown> | undefined
  const client: CombinationRpcClient = {
    rpc(name, args) {
      if (name === 'load_source_combination_batch') return Promise.resolve({ data: input, error: null })
      plan = (args.p_groups as Array<Record<string, unknown>>)[0]
      return Promise.resolve({ data: { groups: 1, gated: 1, stale: 0 }, error: null })
    },
  }
  await combineStagingSources(client, 'venues')
  assert.equal(plan?.needs_review, true)
  const decision = (plan?.decisions as Array<Record<string, unknown>>).find((d) => d.path === 'description')!
  assert.equal(decision.action, 'review')
  assert.deepEqual(decision.sources, ['website'])
})

Deno.test('combination failures propagate and read failures cannot write', async () => {
  const calls: string[] = []
  const readFailure: CombinationRpcClient = {
    rpc(name) { calls.push(name); return Promise.resolve({ data: null, error: { message: 'read failed' } }) },
  }
  await assert.rejects(() => combineStagingSources(readFailure, 'venues'), /source combination read: read failed/)
  assert.deepEqual(calls, ['load_source_combination_batch'])
  const writeFailure: CombinationRpcClient = {
    rpc(name) {
      return Promise.resolve(name === 'load_source_combination_batch'
        ? { data: batch(), error: null }
        : { data: null, error: { message: 'write failed' } })
    },
  }
  await assert.rejects(() => combineStagingSources(writeFailure, 'venues'), /source combination write: write failed/)
})

Deno.test('source combinations reject unsupported targets and bound batch sizes', async () => {
  const limits: unknown[] = []
  const client: CombinationRpcClient = {
    rpc(_name, args) {
      limits.push(args.p_limit)
      return Promise.resolve({ data: { pending: [], canonical: {}, history: {} }, error: null })
    },
  }
  assert.deepEqual(await combineStagingSources(client, 'unsupported'), { groups: 0, gated: 0 })
  assert.deepEqual(limits, [])
  await combineStagingSources(client, 'venues', undefined, 0)
  await combineStagingSources(client, 'venues', undefined, 900)
  assert.deepEqual(limits, [1, 500])
})
