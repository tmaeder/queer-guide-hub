import { assertEquals, assertMatch } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { applyOnce, confirmedApply } from './confirmed-apply.ts'

Deno.test('only an explicit guarded acknowledgement credits a disposition', () => {
  for (const state of ['grounded', 'unsupported', 'no_source', 'already_verified']) {
    assertEquals(confirmedApply(state, { data: { ok: true, state }, error: null }), 'applied')
  }
})

Deno.test('stale and missing records are refusals rather than grounded writes', () => {
  for (const error of ['stale', 'not_found']) {
    assertEquals(confirmedApply('grounded', { data: { ok: false, error }, error: null }), 'refused')
  }
})

Deno.test('unacknowledged or mismatched writes are unknown, never credited', () => {
  const responses = [
    { data: null, error: { message: 'synthetic transport error' } },
    { data: null, error: null },
    { data: { ok: true, state: 'unsupported' }, error: null },
    { data: { ok: 'true', state: 'grounded' }, error: null },
    { data: { ok: true, state: 'grounded' }, error: { message: 'synthetic transport error' } },
  ]
  for (const response of responses) assertEquals(confirmedApply('grounded', response), 'unknown')
})

Deno.test('an acknowledged or refused apply is invoked exactly once', async () => {
  for (const [data, expected] of [
    [{ ok: true, state: 'grounded' }, 'applied'],
    [{ ok: false, error: 'stale' }, 'refused'],
  ] as const) {
    let calls = 0
    assertEquals(await applyOnce('grounded', async () => {
      calls++
      return { data, error: null }
    }), expected)
    assertEquals(calls, 1)
  }
})

Deno.test('a rejected or ambiguous apply is not repeated', async () => {
  let calls = 0
  assertEquals(await applyOnce('grounded', async () => {
    calls++
    throw new Error('synthetic response lost')
  }), 'unknown')
  assertEquals(calls, 1)
  assertEquals(await applyOnce('grounded', async () => {
    calls++
    return { data: null, error: { message: 'synthetic response lost' } }
  }), 'unknown')
  assertEquals(calls, 2)
})

Deno.test('handler retains guarded primary arguments and never calls again for unknown', async () => {
  const source = await Deno.readTextFile(new URL('./index.ts', import.meta.url))
  assertEquals((source.match(/rpc\('personality_source_verify_apply'/g) ?? []).length, 1)
  // Before dispatch, reserve the finishing window; a budget error defers without writing.
  assertMatch(source, /if \(!dryRun\) \{\s*let applyTimeout: number\s*try \{\s*requireBudget\(finishDeadline, APPLY_RESERVE_MS\)\s*applyTimeout = requireBudget\(finishDeadline\)\s*\} catch \{\s*deferred = candidates\.length - i\s*tally\.deferred = \(tally\.deferred \?\? 0\) \+ 1\s*results\.push\(\{ id: c\.id, name: c\.name, state: 'deferred', detail: 'apply not dispatched' \}\)\s*break\s*\}\s*const disposition = await applyOnce\(out\.state, \(\) =>\s*supabase\.rpc\('personality_source_verify_apply', \{\s*p_id: c\.id, p_result: \{ \.\.\.out, fingerprint: c\.fingerprint \},\s*\}\)\.abortSignal\(AbortSignal\.timeout\(applyTimeout\)\)\s*\)/)
  assertMatch(source, /if \(disposition === 'applied'\) changed\+\+/)
  assertMatch(source, /state: disposition === 'refused' \? 'apply_refused' : 'apply_unknown'/)
  assertMatch(source, /return jsonResponse\(verifierResponse\(dryRun, changed, tally, results, deferred\), 200, req\)/)
  assertMatch(source, /tally\.error = \(tally\.error \?\? 0\) \+ 1/)
})
