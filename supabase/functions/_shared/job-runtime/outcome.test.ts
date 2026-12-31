import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  classifyResponse, classifyThrown, isCallableFunctionName, MAX_WAIT_MS, waitBudgetMs,
} from './outcome.ts'

Deno.test('2xx with a normal source body succeeds and carries counts', () => {
  const o = classifyResponse({
    status: 200,
    bodyText: JSON.stringify({ success: true, items: 12, items_total: 40, items_processed: 12, items_succeeded: 12 }),
  })
  assertEquals(o.status, 'succeeded')
  assertEquals(o.examined, 40)
  assertEquals(o.changed, 12)
  assertEquals(o.error, null)
})

Deno.test('a skipped source (missing credentials) is a success, not a failure', () => {
  const o = classifyResponse({
    status: 200,
    bodyText: JSON.stringify({ success: true, skipped: true, reason: 'no key', items: 0, items_total: 0 }),
  })
  assertEquals(o.status, 'succeeded')
  assertEquals(o.examined, 0)
})

Deno.test('2xx saying success:false fails and is not retried', () => {
  const o = classifyResponse({ status: 200, bodyText: JSON.stringify({ success: false, error: 'bad feed' }) })
  assertEquals(o.status, 'failed')
  assertEquals(o.retryable, false)
  assertEquals(o.error, 'HTTP 200: bad feed')
})

Deno.test('gateway IDLE_TIMEOUT is partial (outcome unknown), never a failure', () => {
  const o = classifyResponse({ status: 504, bodyText: '{"code":"IDLE_TIMEOUT","message":"..."}' })
  assertEquals(o.status, 'partial')
  assertEquals(o.retryable, false)
})

Deno.test('other 5xx fail and may be retried', () => {
  const o = classifyResponse({ status: 503, bodyText: 'upstream down' })
  assertEquals(o.status, 'failed')
  assertEquals(o.retryable, true)
})

Deno.test('4xx fails and is not retried', () => {
  const o = classifyResponse({ status: 401, bodyText: JSON.stringify({ error: 'Invalid authorization' }) })
  assertEquals(o.status, 'failed')
  assertEquals(o.retryable, false)
  assertEquals(o.error, 'HTTP 401: Invalid authorization')
})

Deno.test('a non-JSON 200 still succeeds, with no counts', () => {
  const o = classifyResponse({ status: 200, bodyText: 'ok' })
  assertEquals(o.status, 'succeeded')
  assertEquals(o.examined, null)
  assertEquals(o.changed, null)
})

Deno.test('a huge body is truncated rather than stored whole', () => {
  const o = classifyResponse({ status: 200, bodyText: JSON.stringify({ success: true, blob: 'x'.repeat(10_000) }) })
  assertEquals(o.status, 'succeeded')
  assertEquals((o.result as Record<string, unknown>).truncated, true)
})

Deno.test('counts reject negatives, fractions and non-numbers', () => {
  const o = classifyResponse({ status: 200, bodyText: JSON.stringify({ items_total: -1, items_processed: 2.5, items: '7' }) })
  assertEquals(o.examined, null)
  assertEquals(o.changed, null)
})

Deno.test('giving up waiting is partial; a dropped connection is a retryable failure', () => {
  assertEquals(classifyThrown(new Error('signal timed out'), true).status, 'partial')
  const dropped = classifyThrown(new TypeError('connection reset'), false)
  assertEquals(dropped.status, 'failed')
  assertEquals(dropped.retryable, true)
})

Deno.test('only plain function names are callable, and never the runner itself', () => {
  assertEquals(isCallableFunctionName('source-haz-ch'), true)
  assertEquals(isCallableFunctionName('job-runner'), false)
  assertEquals(isCallableFunctionName('../rest/v1/rpc/x'), false)
  assertEquals(isCallableFunctionName('evil.example.com'), false)
  assertEquals(isCallableFunctionName('Source-Haz'), false)
  assertEquals(isCallableFunctionName(''), false)
  assertEquals(isCallableFunctionName(undefined), false)
})

Deno.test('the wait budget is clamped below the platform wall clock', () => {
  assertEquals(waitBudgetMs(500_000), MAX_WAIT_MS)
  assertEquals(waitBudgetMs(1), 5_000)
  assertEquals(waitBudgetMs(120_000), 120_000)
  assertEquals(waitBudgetMs('x'), 120_000)
})

const validDeferral = {
  success: false, partial: true, reason: 'verifier_deadline_deferred',
  processed: 2, examined: 2, changed: 1, deferred: 3,
  tally: { grounded: 1, deferred: 1 },
  results: [{ state: 'grounded' }, { state: 'deferred' }],
}
const sourceVerifier = 'personality-source-verify'
const classifyDeferral = (body: unknown, status = 200, target = sourceVerifier) =>
  classifyResponse({ status, bodyText: JSON.stringify(body) }, target)

Deno.test('verified verifier deferral is partial with exact confirmed counts, no retry', () => {
  const actual = classifyDeferral(validDeferral)
  assertEquals(actual, {
    status: 'partial', retryable: false, examined: 2, changed: 1,
    error: 'verifier deadline reached; remaining candidates deferred',
    result: { http_status: 200, body: { partial: true, reason: validDeferral.reason,
      examined: 2, processed: 2, changed: 1, deferred: 3 } },
  })
})

Deno.test('all unexamined candidates deferred is truthful even at zero processed', () => {
  const actual = classifyDeferral({ ...validDeferral, processed: 0, examined: 0,
    changed: 0, deferred: 20, tally: {}, results: [] })
  assertEquals([actual.status, actual.examined, actual.changed, actual.retryable], ['partial', 0, 0, false])
})

Deno.test('contradictory or malformed verifier deferral fails closed without untrusted counts', () => {
  const patches: Record<string, unknown>[] = [
    { success: true }, { partial: false }, { partial: undefined }, { reason: 'wrong' },
    { deferred: 0 }, { deferred: -1 }, { deferred: 1.2 }, { deferred: '3' },
    { deferred: 20 }, { examined: -1 }, { examined: '2' }, { processed: 1 },
    { changed: 2 }, { changed: 2.5 }, { results: [] }, { results: {} },
    { tally: null }, { tally: { grounded: 1, deferred: 2 } },
    { tally: { grounded: 1, deferred: 0 } },
    { tally: { grounded: 1, deferred: 1, extra: -1 } },
    { results: [{ state: 'grounded' }, { state: 'grounded' }] },
    { tally: { grounded: 1, deferred: '1' } },
  ]
  for (const patch of patches) {
    const actual = classifyDeferral({ ...validDeferral, ...patch })
    assertEquals([actual.status, actual.retryable, actual.examined, actual.changed],
      ['failed', false, null, null], JSON.stringify(patch))
  }
  assertEquals(classifyDeferral(validDeferral, 206).status, 'failed')
  assertEquals(classifyDeferral(validDeferral, 503).retryable, false)
  assertEquals(classifyDeferral({ success: true, deferred: 2 }).status, 'failed')
})

Deno.test('verifier ordinary responses retain original mapping; other targets cannot claim partial', () => {
  for (const [status, body] of [
    [200, { success: true, examined: 2, changed: 1 }],
    [200, { success: true, examined: 2, changed: 1, deferred: 0 }],
    [200, { success: false, error: 'bad feed' }],
    [429, { error: 'rate limit' }], [503, { error: 'upstream' }],
    [504, { code: 'IDLE_TIMEOUT' }],
  ] as const) {
    const res = { status, bodyText: JSON.stringify(body) }
    assertEquals(classifyResponse(res, sourceVerifier), classifyResponse(res))
  }
  for (const target of ['source-haz-ch', 'personality-source-verify-copy', 'job-runner', 'other']) {
    for (const status of [200, 206, 429, 503, 504]) {
      const res = { status, bodyText: JSON.stringify(validDeferral) }
      assertEquals(classifyResponse(res, target), classifyResponse(res))
    }
  }
})
