import { assertEquals, assertRejects } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import { mergeListingI18n, type RpcClient } from './listing-i18n.ts'

function stub(result: { data?: unknown; error?: { message: string } | null }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const client: RpcClient & { calls: typeof calls } = {
    calls,
    rpc(fn, args) {
      calls.push({ fn, args })
      return Promise.resolve({ data: result.data ?? null, error: result.error ?? null })
    },
  }
  return client
}

Deno.test('mergeListingI18n: one rpc carrying the patch, text and touch', async () => {
  const c = stub({ data: 'applied' })
  const ok = await mergeListingI18n(c, { id: 'l-1', field: 'title', patch: { de: 'Hose' }, text: 'Trousers' })
  assertEquals(ok, true)
  assertEquals(c.calls, [
    {
      fn: 'merge_listing_i18n',
      args: { p_id: 'l-1', p_field: 'title', p_patch: { de: 'Hose' }, p_text: 'Trousers', p_touch: false },
    },
  ])
})

Deno.test('mergeListingI18n: text and touch default to leave-alone', async () => {
  const c = stub({ data: 'applied' })
  await mergeListingI18n(c, { id: 'l-1', field: 'description', patch: { _recovery_version: 'v1' } })
  assertEquals(c.calls[0].args.p_text, null)
  assertEquals(c.calls[0].args.p_touch, false)
})

Deno.test('mergeListingI18n: a missing listing returns false', async () => {
  assertEquals(await mergeListingI18n(stub({ data: 'not_found' }), { id: 'x', field: 'title', patch: {} }), false)
})

Deno.test('mergeListingI18n: a DB error throws', async () => {
  await assertRejects(
    () => mergeListingI18n(stub({ error: { message: 'boom' } }), { id: 'x', field: 'title', patch: {} }),
    Error,
    'merge_listing_i18n failed: boom',
  )
})
