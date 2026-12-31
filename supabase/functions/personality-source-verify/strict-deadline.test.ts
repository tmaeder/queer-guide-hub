import { assertEquals, assertRejects, assertThrows } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { InvocationDeferred, requireBudget, waitWithinDeadline, withInvocationDeadline } from './strict-invocation-deadline.ts'
import { boundSourceFetch } from './source-fetch.ts'

function hung(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason)
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
}

Deno.test('strict deadline prevents dispatch with exhausted budget', async () => {
  let calls = 0
  await assertRejects(() => withInvocationDeadline(Date.now() - 1, 1000, async () => ++calls), InvocationDeferred)
  assertEquals(calls, 0)
  assertThrows(() => requireBudget(Date.now() + 20, 20), InvocationDeferred)
})

Deno.test('caller deadline and ordinary provider timeout stay distinct', async () => {
  await assertRejects(() => withInvocationDeadline(Date.now() + 75, 1000, hung), InvocationDeferred)
  await assertRejects(() => withInvocationDeadline(Date.now() + 2000, 30, hung), DOMException)
})

Deno.test('a source helper swallowing an abort cannot invent no_source', async () => {
  await assertRejects(() => withInvocationDeadline(Date.now() + 75, 1000, async signal => {
    try { return await hung(signal) } catch { return null }
  }), InvocationDeferred)
})

Deno.test('source fetch combines original and invocation aborts before dispatch', async () => {
  const parent = new AbortController()
  const perSource = new AbortController()
  let calls = 0
  const fake: typeof fetch = (_input, init) => {
    calls++
    if (!init?.signal) throw new Error('Expected abort signal')
    return hung(init.signal)
  }
  const bounded = boundSourceFetch(parent.signal, fake)
  const pending = bounded('https://example.invalid', { signal: perSource.signal })
  perSource.abort(new DOMException('source timeout', 'TimeoutError'))
  await assertRejects(() => pending, DOMException, 'source timeout')
  parent.abort()
  assertThrows(() => bounded('https://example.invalid'), DOMException)
  assertEquals(calls, 1)
})

Deno.test('over-budget backoff defers; normal below-budget results remain intact', async () => {
  await assertRejects(() => waitWithinDeadline(Date.now() + 30, 60_000), InvocationDeferred)
  assertEquals(await withInvocationDeadline(Date.now() + 1000, 500, async () => 42), 42)
})
