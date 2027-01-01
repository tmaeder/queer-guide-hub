import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { classifyResponse } from '../_shared/job-runtime/outcome.ts'
import { verifierResponse } from './verifier-response.ts'

const classify = (body: unknown) =>
  classifyResponse({ status: 200, bodyText: JSON.stringify(body) }, 'personality-source-verify')

Deno.test('actual verifier response agrees with the runner for an entirely deferred batch', () => {
  const payload = verifierResponse(false, 0, {}, [], 20)
  assertEquals(payload, {
    success: false, dry_run: false, processed: 0, examined: 0, changed: 0,
    tally: {}, results: [], partial: true, reason: 'verifier_deadline_deferred', deferred: 20,
  })
  const o = classify(payload)
  assertEquals([o.status, o.examined, o.changed, o.retryable], ['partial', 0, 0, false])
})

Deno.test('confirmed work and a deferred candidate preserve exact counts without a retry', () => {
  const results = [{ state: 'grounded' }, { state: 'deferred' }]
  const payload = verifierResponse(false, 1, { grounded: 1, deferred: 1 }, results, 3)
  assertEquals(classify(payload), {
    status: 'partial', retryable: false, examined: 2, changed: 1,
    error: 'verifier deadline reached; remaining candidates deferred',
    result: { http_status: 200, body: {
      partial: true, reason: 'verifier_deadline_deferred', examined: 2, processed: 2, changed: 1, deferred: 3,
    }},
  })
  const bad = classify({ ...payload, success: true })
  assertEquals([bad.status, bad.examined, bad.changed, bad.retryable], ['failed', null, null, false])
})

Deno.test('complete success and dry-run retain their existing response and count shapes', () => {
  for (const dryRun of [false, true]) {
    const results = [{ state: 'grounded' }]
    const changed = dryRun ? 0 : 1
    const payload = verifierResponse(dryRun, changed, { grounded: 1 }, results, 0)
    assertEquals(payload, {
      success: true, dry_run: dryRun, processed: 1, examined: 1, changed,
      tally: { grounded: 1 }, results,
    })
    assertEquals([classify(payload).status, classify(payload).examined, classify(payload).changed], ['succeeded', 1, changed])
  }
})

Deno.test('other runner invariants remain fail-closed instead of accepting impossible deferrals', () => {
  const bad = verifierResponse(false, 2, { grounded: 1, deferred: 1 }, [{ state: 'grounded' }, { state: 'deferred' }], 1)
  assertEquals([classify(bad).status, classify(bad).changed], ['failed', null])
})
