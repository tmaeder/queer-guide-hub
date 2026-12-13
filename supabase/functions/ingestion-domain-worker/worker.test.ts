// The worker reached the repo on 2026-12-12 from its deployed bundle (it had
// been deployed from a branch that never merged). These pin the two pure
// modules before the job runtime starts calling it.
import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { runDomainStages, isTransientStageError, sqlStageTimeoutMs, type DomainStage } from './runner.ts'
import { finalizeQueueWithRetry, QueueFinalizationError } from './finalization.ts'

const stages: DomainStage[] = [{ name: 'normalize', endpoint: 'pipeline-normalize' }, { name: 'validate' }, { name: 'dedup' }]

Deno.test('runs every stage from the cursor and sums the counts', async () => {
  const seen: string[] = []
  const r = await runDomainStages(stages, 1, async (s) => {
    seen.push(s.name)
    return { items_processed: 4, items_succeeded: 3 }
  })
  assertEquals(seen, ['validate', 'dedup'])
  assertEquals([r.examined, r.changed, r.nextStage, r.more, r.error], [8, 6, 0, false, null])
})

Deno.test('a failing stage stops the batch at that stage', async () => {
  const r = await runDomainStages(stages, 0, async (s) => (s.name === 'validate' ? { success: false, error: 'bad' } : {}))
  assertEquals(r.nextStage, 1)
  assertEquals(r.error, 'validate: bad')
})

Deno.test('a deferred stage leaves more work at that stage', async () => {
  const r = await runDomainStages(stages, 0, async (s) => (s.name === 'validate' ? { circuit_tripped: 1 } : {}))
  assertEquals([r.deferred, r.more, r.nextStage], [true, true, 1])
})

Deno.test('stops before a stage once under 15s remain', async () => {
  let t = 0
  const r = await runDomainStages(stages, 0, async () => {
    t += 45_000
    return {}
  }, () => t)
  assertEquals([r.more, r.nextStage], [true, 1])
})

Deno.test('rejects a cursor outside the stage list', async () => {
  await assertRejects(() => runDomainStages(stages, 3, async () => ({})), Error, 'invalid_stage_cursor')
})

Deno.test('finalization retries a transient failure and reports the recovery', async () => {
  let calls = 0
  const r = await finalizeQueueWithRetry(async () => {
    calls++
    return calls < 3 ? { data: null, error: { code: '57P01', message: 'terminating' } } : { data: { ok: true }, error: null }
  }, { sleep: async () => {}, random: () => 0.5 })
  assertEquals([calls, r.attempts, r.recovered], [3, 3, true])
})

Deno.test('finalization does not retry a permanent failure', async () => {
  let calls = 0
  const err = await assertRejects(() => finalizeQueueWithRetry(async () => {
    calls++
    return { data: null, error: { code: '23505', message: 'duplicate' } }
  }, { sleep: async () => {} }), QueueFinalizationError)
  assertEquals(calls, 1)
  assert(err instanceof QueueFinalizationError && err.attempts === 1)
})

Deno.test('timeouts and lock waits are transient, a bad cohort is not', () => {
  for (const m of ['commit: canceling statement due to statement timeout', 'Signal timed out.',
    'finish: TimeoutError: Signal timed out.', 'normalize: HTTP 504', 'lease_expired_or_paused'])
    assert(isTransientStageError(m), m)
  for (const m of ['review: stage reported failures', 'normalize: HTTP 500', 'invalid cohort', null, ''])
    assert(!isTransientStageError(m), String(m))
})

Deno.test('the SQL stage gets the stage budget, never less than PostgREST gave it', () => {
  assertEquals([sqlStageTimeoutMs(30_000), sqlStageTimeoutMs(12_000), sqlStageTimeoutMs(5_000), sqlStageTimeoutMs(90_000)],
    [28_000, 10_000, 8_000, 28_000])
})
