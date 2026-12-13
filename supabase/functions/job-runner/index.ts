/**
 * job-runner — the worker for the job runtime (docs/architecture/job-runtime.md).
 *
 * Woken by the `job_runtime_tick` cron only when a job is due. It claims jobs
 * from public.runtime_jobs, answers the tick at once (so the tick's own 30s
 * HTTP timeout never races the work), then calls each job's target function,
 * WAITS for the answer and records it with job_finish. The run row the enqueue
 * created is finalised by that call, which is what drives the existing
 * consecutive_failures / auto-pause logic.
 *
 * If this function dies mid-job, the job's lease expires and job_claim closes
 * it as 'partial' (outcome unknown) -- never as a failure.
 */
import { callRpc } from '../_shared/pg-rpc.ts'
import { corsResponse, errorResponse, getServiceClient, jsonResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import { claimAndRun, type RunnerDeps } from '../_shared/job-runtime/runner.ts'

/**
 * Jobs claimed per invocation. job_runtime_tick wakes this function every 30
 * seconds, so this number caps how many jobs the runtime starts per hour
 * (~115 invocations an hour on prod). At 6 that was ~700/h, and every
 * invocation was full from 2026-12-12 on: the email ticks added ~290 jobs/h at
 * priority 20, priority 100 kept a queue of ~30 and priority 150/200 stopped
 * (translations waited up to 18 h). Demand measured then was ~920/h.
 *
 * Concurrency is still bounded by job_claim's own running cap (p_max_running,
 * default 12), which this must not exceed: a claim never returns more jobs than
 * free running slots. Most jobs take seconds, so ~12 slots are rarely in use.
 */
const CLAIM_LIMIT = 12

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await callRpc<T>(fn, args, 20_000)
  if (!r.ok) throw new Error(`${fn}: ${r.error ?? 'failed'}`)
  return r.data as T
}

Deno.serve(withErrorReporting('job-runner', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const auth = await requireInternalOrAdmin(req, getServiceClient())
  if (auth instanceof Response) return auth

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceKey) return errorResponse('job-runner is missing service credentials', 500, req)

  const deps: RunnerDeps = {
    rpc,
    fetch,
    supabaseUrl,
    bearer: serviceKey,
    internalSecret: Deno.env.get('INTERNAL_INVOKE_SECRET') ?? null,
  }
  const worker = `edge:${crypto.randomUUID()}`

  let claimed
  try {
    claimed = await claimAndRun(worker, CLAIM_LIMIT, deps)
  } catch (err) {
    return errorResponse(`claim failed: ${(err as Error).message}`, 500, req)
  }

  const background = claimed.done.then((reports) => {
    for (const r of reports) {
      console.log(`[job-runner] job ${r.id} ${r.status} in ${r.duration_ms}ms${r.error ? ` — ${r.error}` : ''}`)
    }
  })
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime
  if (runtime) runtime.waitUntil(background)
  else await background // local `supabase functions serve`: no background tasks

  return jsonResponse({
    success: true,
    worker,
    claimed: claimed.claimed.map((j) => ({ id: j.id, function: j.payload?.function ?? null })),
    items: claimed.claimed.length,
  }, 200, req)
}))
