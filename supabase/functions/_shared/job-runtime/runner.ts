/**
 * Job runtime worker loop.
 *
 * Dependencies are injected (fetch, rpc, clock) so the loop is unit-tested
 * without a network or a database. The same module runs inside the
 * `job-runner` edge function today and can run in a long-lived process later:
 * nothing here depends on the edge runtime.
 */
import {
  classifyResponse, classifyThrown, isCallableFunctionName, type Outcome, waitBudgetMs,
} from './outcome.ts'

export interface RuntimeJob {
  id: number
  kind: string
  automation_run_id: number | null
  payload: { function?: unknown; body?: unknown; timeout_ms?: unknown }
  attempts: number
  max_attempts: number
}

export interface RunnerDeps {
  /** Call a Postgres function with the service role. Throws on failure. */
  rpc: <T>(fn: string, args: Record<string, unknown>) => Promise<T>
  fetch: typeof fetch
  supabaseUrl: string
  /** Bearer for the functions gateway. */
  bearer: string
  internalSecret: string | null
  now?: () => number
  /** Wait between job_finish attempts. Defaults to setTimeout. */
  sleep?: (ms: number) => Promise<void>
}

/**
 * Waits before each retry of job_finish. A failed job_finish leaves the job
 * running until its lease expires and it closes 'partial', losing the outcome.
 * Measured 2026-12-12: eight job_finish calls hit the 8s statement timeout in
 * one ten-minute slow period and all eight outcomes were lost that way. A
 * retry is safe: a cancelled statement rolls back, and if an earlier attempt
 * did commit, job_finish sees the job is no longer running and keeps the
 * outcome already recorded.
 */
export const FINISH_RETRY_DELAYS_MS = [2_000, 8_000]

/**
 * A retry is skipped when it could not finish inside the edge wall clock
 * (400s): jobs start when the invocation does, so the time since the job
 * started, plus the delay and one more statement timeout (8s), must stay
 * under this.
 */
export const FINISH_RETRY_DEADLINE_MS = 392_000
const STATEMENT_TIMEOUT_MS = 8_000

export interface JobReport {
  id: number
  status: Outcome['status']
  duration_ms: number
  error: string | null
}

async function invokeFunction(job: RuntimeJob, deps: RunnerDeps): Promise<Outcome> {
  const fn = job.payload.function
  if (!isCallableFunctionName(fn)) {
    return {
      status: 'failed', retryable: false, examined: null, changed: null, result: null,
      error: `job payload names no callable function (${String(fn).slice(0, 80)})`,
    }
  }
  const body = job.payload.body && typeof job.payload.body === 'object' ? job.payload.body : {}
  const controller = new AbortController()
  const budget = waitBudgetMs(job.payload.timeout_ms)
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, budget)
  try {
    const res = await deps.fetch(`${deps.supabaseUrl}/functions/v1/${fn}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${deps.bearer}`,
        ...(deps.internalSecret ? { 'X-Internal-Secret': deps.internalSecret } : {}),
        ...(job.automation_run_id ? { 'X-Automation-Run-Id': String(job.automation_run_id) } : {}),
        'X-Runtime-Job-Id': String(job.id),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    const bodyText = await res.text()
    return classifyResponse({ status: res.status, bodyText }, fn)
  } catch (err) {
    return classifyThrown(err, timedOut)
  } finally {
    clearTimeout(timer)
  }
}

/** Run one claimed job to completion and record the outcome. Never throws. */
export async function runJob(job: RuntimeJob, worker: string, deps: RunnerDeps): Promise<JobReport> {
  const now = deps.now ?? Date.now
  const started = now()
  let outcome: Outcome
  try {
    outcome = job.kind === 'invoke_function'
      ? await invokeFunction(job, deps)
      : {
          status: 'failed', retryable: false, examined: null, changed: null, result: null,
          error: `unknown job kind ${job.kind}`,
        }
  } catch (err) {
    outcome = classifyThrown(err, false)
  }
  const duration = Math.max(0, Math.round(now() - started))
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const args = {
    p_id: job.id,
    p_worker: worker,
    p_status: outcome.status,
    p_result: outcome.result,
    p_error: outcome.error,
    p_examined: outcome.examined,
    p_changed: outcome.changed,
    p_duration_ms: duration,
    p_retry: outcome.retryable,
  }
  for (let attempt = 0; ; attempt++) {
    try {
      await deps.rpc('job_finish', args)
      break
    } catch (err) {
      const delay = FINISH_RETRY_DELAYS_MS[attempt]
      if (delay !== undefined && now() - started + delay + STATEMENT_TIMEOUT_MS < FINISH_RETRY_DEADLINE_MS) {
        console.warn(`[job-runtime] job_finish attempt ${attempt + 1} failed for job ${job.id}, retrying:`, err)
        await sleep(delay)
        continue
      }
      // The lease will expire and the job closes 'partial'. Say so loudly: this
      // is the one place an outcome can still be lost.
      console.error(`[job-runtime] job_finish failed for job ${job.id}:`, err)
      break
    }
  }
  return { id: job.id, status: outcome.status, duration_ms: duration, error: outcome.error }
}

/** Claim up to `limit` due jobs and run them concurrently. */
export async function claimAndRun(
  worker: string,
  limit: number,
  deps: RunnerDeps,
): Promise<{ claimed: RuntimeJob[]; done: Promise<JobReport[]> }> {
  const claimed = await deps.rpc<RuntimeJob[]>('job_claim', { p_worker: worker, p_limit: limit })
  const jobs = Array.isArray(claimed) ? claimed : []
  return { claimed: jobs, done: Promise.all(jobs.map((j) => runJob(j, worker, deps))) }
}
