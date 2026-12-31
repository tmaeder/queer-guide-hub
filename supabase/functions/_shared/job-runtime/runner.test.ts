import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { claimAndRun, FINISH_RETRY_DEADLINE_MS, FINISH_RETRY_DELAYS_MS, runJob, type RunnerDeps, type RuntimeJob } from './runner.ts'

function job(over: Partial<RuntimeJob> = {}): RuntimeJob {
  return {
    id: 7, kind: 'invoke_function', automation_run_id: 99,
    payload: { function: 'source-haz-ch', body: { batch_size: 500 }, timeout_ms: 120000 },
    attempts: 1, max_attempts: 1, ...over,
  }
}

function deps(over: Partial<RunnerDeps> & { respond?: (url: string, init: RequestInit) => Promise<Response> } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const requests: { url: string; init: RequestInit }[] = []
  let t = 1000
  const d: RunnerDeps = {
    supabaseUrl: 'https://proj.supabase.co',
    bearer: 'anon',
    internalSecret: 'sekret',
    now: () => (t += 250),
    rpc: async <T>(fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args })
      return (fn === 'job_claim' ? [job()] : { finished: true }) as T
    },
    fetch: (async (url: string, init: RequestInit) => {
      requests.push({ url, init })
      return over.respond ? over.respond(url, init) : new Response(JSON.stringify({ success: true, items: 3, items_total: 9 }))
    }) as typeof fetch,
    ...over,
  }
  return { d, calls, requests }
}

Deno.test('a job calls its own function on the project URL with the internal secret, then reports', async () => {
  const { d, calls, requests } = deps()
  const r = await runJob(job(), 'w1', d)
  assertEquals(r.status, 'succeeded')
  assertEquals(requests[0].url, 'https://proj.supabase.co/functions/v1/source-haz-ch')
  const h = requests[0].init.headers as Record<string, string>
  assertEquals(h['X-Internal-Secret'], 'sekret')
  assertEquals(h['X-Automation-Run-Id'], '99')
  assertEquals(JSON.parse(requests[0].init.body as string), { batch_size: 500 })
  const fin = calls.find((c) => c.fn === 'job_finish')!
  assertEquals(fin.args.p_status, 'succeeded')
  assertEquals(fin.args.p_worker, 'w1')
  assertEquals(fin.args.p_examined, 9)
  assertEquals(fin.args.p_changed, 3)
  assertEquals(fin.args.p_duration_ms, 250)
})

Deno.test('a payload naming another host is refused without any request', async () => {
  const { d, calls, requests } = deps()
  const r = await runJob(job({ payload: { function: 'evil.example.com/x' } }), 'w1', d)
  assertEquals(r.status, 'failed')
  assertEquals(requests.length, 0)
  assertEquals(calls.find((c) => c.fn === 'job_finish')!.args.p_retry, false)
})

Deno.test('a 500 is reported as a retryable failure', async () => {
  const { d, calls } = deps({ respond: async () => new Response('boom', { status: 500 }) })
  await runJob(job(), 'w1', d)
  const fin = calls.find((c) => c.fn === 'job_finish')!
  assertEquals(fin.args.p_status, 'failed')
  assertEquals(fin.args.p_retry, true)
})

Deno.test('a transport error still reaches job_finish', async () => {
  const { d, calls } = deps({ respond: async () => { throw new TypeError('reset') } })
  const r = await runJob(job(), 'w1', d)
  assertEquals(r.status, 'failed')
  assertEquals(calls.filter((c) => c.fn === 'job_finish').length, 1)
})

Deno.test('a failing job_finish does not throw out of runJob', async () => {
  const { d } = deps()
  const slept: number[] = []
  let finishCalls = 0
  d.sleep = async (ms) => { slept.push(ms) }
  d.rpc = async () => { finishCalls++; throw new Error('db down') }
  const r = await runJob(job(), 'w1', d)
  assertEquals(r.status, 'succeeded')
  // Tried once and retried after each delay, then gave up.
  assertEquals(finishCalls, FINISH_RETRY_DELAYS_MS.length + 1)
  assertEquals(slept, FINISH_RETRY_DELAYS_MS)
})

Deno.test('job_finish is retried after a statement timeout and the outcome is kept', async () => {
  const { d, calls } = deps()
  const slept: number[] = []
  d.sleep = async (ms) => { slept.push(ms) }
  const rpc = d.rpc
  let failures = 1
  d.rpc = async <T>(fn: string, args: Record<string, unknown>) => {
    if (fn === 'job_finish' && failures-- > 0) {
      calls.push({ fn, args })
      throw new Error('job_finish: 500: {"code":"57014","message":"canceling statement due to statement timeout"}')
    }
    return rpc<T>(fn, args)
  }
  await runJob(job(), 'w1', d)
  const fins = calls.filter((c) => c.fn === 'job_finish')
  assertEquals(fins.length, 2)
  assertEquals(fins[1].args, fins[0].args)
  assertEquals(fins[1].args.p_status, 'succeeded')
  assertEquals(slept, [FINISH_RETRY_DELAYS_MS[0]])
})

Deno.test('a job_finish that succeeds first time is not retried', async () => {
  const { d, calls } = deps()
  const slept: number[] = []
  d.sleep = async (ms) => { slept.push(ms) }
  await runJob(job(), 'w1', d)
  assertEquals(calls.filter((c) => c.fn === 'job_finish').length, 1)
  assertEquals(slept, [])
})

Deno.test('claimAndRun claims through job_claim and runs every claimed job', async () => {
  const { d, calls } = deps()
  const { claimed, done } = await claimAndRun('w1', 4, d)
  assertEquals(claimed.length, 1)
  assertEquals(calls[0], { fn: 'job_claim', args: { p_worker: 'w1', p_limit: 4 } })
  const reports = await done
  assertEquals(reports.map((r) => r.status), ['succeeded'])
})

Deno.test('an unknown kind fails without a request', async () => {
  const { d, requests } = deps()
  const r = await runJob(job({ kind: 'nope' }), 'w1', d)
  assertEquals(r.status, 'failed')
  assertEquals(requests.length, 0)
})

Deno.test('job_finish is not retried when the retry would outlast the wall clock', async () => {
  const { d } = deps()
  const slept: number[] = []
  let finishCalls = 0
  let t = 0
  // The call itself took almost the whole budget.
  d.now = () => (t += FINISH_RETRY_DEADLINE_MS - 5_000)
  d.sleep = async (ms) => { slept.push(ms) }
  d.rpc = async () => { finishCalls++; throw new Error('db slow') }
  await runJob(job(), 'w1', d)
  assertEquals(finishCalls, 1)
  assertEquals(slept, [])
})

Deno.test('only the validated verifier target reports the deliberate partial marker to job_finish', async () => {
  const body = {
    success: false, partial: true, reason: 'verifier_deadline_deferred',
    processed: 2, examined: 2, changed: 1, deferred: 3,
    tally: { grounded: 1, deferred: 1 },
    results: [{ state: 'grounded' }, { state: 'deferred' }],
    function: 'personality-source-verify',
  }
  for (const fn of ['personality-source-verify', 'source-haz-ch']) {
    const { d, calls, requests } = deps({ respond: async () => new Response(JSON.stringify(body)) })
    const r = await runJob(job({ payload: { function: fn, timeout_ms: 120000 } }), 'w1', d)
    assertEquals(requests[0].url, 'https://proj.supabase.co/functions/v1/' + fn)
    const fin = calls.filter((c) => c.fn === 'job_finish')
    assertEquals(fin.length, 1)
    assertEquals(fin[0].args.p_status, fn === 'personality-source-verify' ? 'partial' : 'failed')
    assertEquals(r.status, fin[0].args.p_status)
    assertEquals(fin[0].args.p_retry, false)
    assertEquals(fin[0].args.p_examined, 2)
    assertEquals(fin[0].args.p_changed, 1)
    if (fn === 'personality-source-verify') {
      assertEquals(fin[0].args.p_result, { http_status: 200,
        body: { partial: true, reason: body.reason, examined: 2, processed: 2, changed: 1, deferred: 3 } })
    }
  }
})
Deno.test('malformed verifier marker reaches job_finish once without retry or claimed counts', async () => {
  const { d, calls } = deps({ respond: async () => new Response(JSON.stringify({
    success: true, partial: true, reason: 'verifier_deadline_deferred', deferred: 2,
    examined: 19, changed: 19,
  })) })
  const r = await runJob(job({ payload: { function: 'personality-source-verify' } }), 'w1', d)
  assertEquals(r.status, 'failed')
  const fin = calls.filter((c) => c.fn === 'job_finish')
  assertEquals(fin.length, 1)
  assertEquals([fin[0].args.p_retry, fin[0].args.p_examined, fin[0].args.p_changed], [false, null, null])
})
