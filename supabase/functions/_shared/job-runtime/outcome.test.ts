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
