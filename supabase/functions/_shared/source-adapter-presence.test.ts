// Guard for marketplace feed presence (migration 99991797618786).
//
// writeToStaging() in refresh mode SKIPS products whose payload is unchanged, so
// marketplace_listings.last_seen_at only moves on change and cannot tell a stable
// product from a delisted one. Presence is therefore stamped for every fetched
// product BEFORE the change-detection loop. These tests pin that:
//   - an unchanged product is still reported present,
//   - only marketplace batches stamp presence,
//   - a failing stamp never fails the sync.

import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.50.5'
import { markMarketplacePresent, writeToStaging, type SourceAdapter } from './source-adapter.ts'

type RpcCall = { fn: string; args: Record<string, unknown> }

function fakeClient(opts: { existingNormalized?: unknown; rpcError?: string; rpcThrows?: boolean } = {}) {
  const rpcCalls: RpcCall[] = []
  const writes: string[] = []
  const chain = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () =>
      Promise.resolve({
        data: opts.existingNormalized === undefined
          ? null
          : { id: 'stg-1', normalized_data: opts.existingNormalized, disposition: 'committed' },
        error: null,
      }),
    insert: () => { writes.push('insert'); return Promise.resolve({ error: null }) },
    update: () => ({ eq: () => { writes.push('update'); return Promise.resolve({ error: null }) } }),
  }
  const client = {
    from: () => chain,
    rpc: (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args })
      if (opts.rpcThrows) return Promise.reject(new Error('network down'))
      return Promise.resolve(opts.rpcError
        ? { data: null, error: { message: opts.rpcError } }
        : { data: (args.p_ids as string[]).length, error: null })
    },
  }
  return { client: client as unknown as SupabaseClient, rpcCalls, writes }
}

const adapter: SourceAdapter = {
  name: 'cherrykitten',
  entityType: 'marketplace_listing',
  fetch: () => Promise.resolve([]),
  normalize: (raw) => ({ entityType: 'marketplace_listing', title: String(raw.data.title) } as never),
  getSourceId: (raw) => raw.sourceId,
}

Deno.test('an UNCHANGED product is still stamped present', async () => {
  const { client, rpcCalls, writes } = fakeClient({
    existingNormalized: { entityType: 'marketplace_listing', title: 'Harness' },
  })
  const touched = await writeToStaging(
    client,
    adapter,
    [{ sourceId: 'p-1', data: { title: 'Harness' } }],
    { targetTable: 'marketplace_listings', refresh: true } as never,
  )
  assertEquals(touched, 0) // unchanged: no staging write
  assertEquals(writes, [])
  assertEquals(rpcCalls.length, 1) // but presence is recorded
  assertEquals(rpcCalls[0].fn, 'marketplace_mark_present')
  assertEquals(rpcCalls[0].args, { p_source_name: 'cherrykitten', p_ids: ['p-1'] })
})

Deno.test('a non-marketplace refresh batch does not stamp marketplace presence', async () => {
  const { client, rpcCalls } = fakeClient({ existingNormalized: { entityType: 'marketplace_listing', title: 'X' } })
  await writeToStaging(client, adapter, [{ sourceId: 'h-1', data: { title: 'X' } }],
    { targetTable: 'hotels', refresh: true } as never)
  assertEquals(rpcCalls.length, 0)
})

Deno.test('a failing stamp never fails the sync', async () => {
  for (const o of [{ rpcError: 'permission denied' }, { rpcThrows: true }]) {
    const { client } = fakeClient(o)
    assertEquals(await markMarketplacePresent(client, 'cherrykitten', ['a', 'b']), 0)
  }
})

Deno.test('ids are sent in chunks of at most 1000 and empty ids are dropped', async () => {
  const { client, rpcCalls } = fakeClient()
  const ids = Array.from({ length: 2500 }, (_, i) => `id-${i}`).concat(['', ''])
  const stamped = await markMarketplacePresent(client, 'cherrykitten', ids)
  assertEquals(stamped, 2500)
  assertEquals(rpcCalls.map((c) => (c.args.p_ids as string[]).length), [1000, 1000, 500])
})

Deno.test('location batches shrink on database timeout and skip only known duplicates', async () => {
  const fixture = Array.from({ length: 100 }, (_, n) => ({ sourceId: String(n), data: { title: 'Example' } }))
  const attemptedSizes: number[] = []
  const storedIds = new Set(['2'])
  const client = {
    from: () => ({
      insert: (payload: { source_entity_id: string } | { source_entity_id: string }[]) => {
        const batch = Array.isArray(payload) ? payload : [payload]
        attemptedSizes.push(batch.length)
        if (batch.length > 40) return Promise.resolve({ error: { code: '57014' } })
        const ids = batch.map((row) => row.source_entity_id)
        if (ids.some((id) => storedIds.has(id))) return Promise.resolve({ error: { code: '23505' } })
        for (const id of ids) storedIds.add(id)
        return Promise.resolve({ error: null })
      },
    }),
  } as unknown as SupabaseClient

  const result = await writeToStaging(client, { ...adapter, entityType: 'organization' }, fixture,
    { targetTable: 'organizations', batchSize: 200, dryRun: false })

  assertEquals(result, 99)
  assertEquals(storedIds.size, 100)
  assertEquals(attemptedSizes, [75, 37, ...Array(37).fill(1), 37, 26])
})
