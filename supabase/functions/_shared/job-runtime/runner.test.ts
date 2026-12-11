import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { claimAndRun, runJob, type RunnerDeps, type RuntimeJob } from './runner.ts'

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
  d.rpc = async () => { throw new Error('db down') }
  const r = await runJob(job(), 'w1', d)
  assertEquals(r.status, 'succeeded')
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
