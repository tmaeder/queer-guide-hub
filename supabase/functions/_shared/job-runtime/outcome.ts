/**
 * Outcome classification for the job runtime.
 *
 * Pure. One place decides what a target function's answer MEANS, so the
 * runner, its tests and the docs cannot disagree. The rules are the ones the
 * pg_net reaper already encodes (admin_automation_reap_runs), restated for a
 * caller that actually waits for the answer:
 *
 *   * 2xx and the body does not say success:false  -> succeeded
 *   * a 2xx body saying success:false               -> failed
 *   * 504 carrying the gateway's IDLE_TIMEOUT       -> partial (nobody was
 *     listening any more; the work may well have finished)
 *   * we gave up waiting (abort / timeout)          -> partial
 *   * 5xx                                           -> failed, retryable
 *   * 4xx                                           -> failed, not retryable
 *   * a transport error with no response at all     -> failed, retryable
 *
 * 'partial' never touches consecutive_failures, so a slow-but-healthy job is
 * not auto-paused on the absence of evidence.
 */

export type JobStatus = 'succeeded' | 'failed' | 'partial'

export interface Outcome {
  status: JobStatus
  retryable: boolean
  error: string | null
  examined: number | null
  changed: number | null
  /** Bounded copy of the target's answer, for the run row. */
  result: Record<string, unknown> | null
}

export interface ResponseLike {
  status: number
  bodyText: string
}

const RESULT_TEXT_CAP = 4000

function firstCount(body: Record<string, unknown>, keys: string[]): number | null {
  for (const k of keys) {
    const v = body[k]
    if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 2_147_483_647) return v
  }
  return null
}

function parseBody(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function boundedResult(status: number, text: string, body: Record<string, unknown> | null) {
  if (body && text.length <= RESULT_TEXT_CAP) return { http_status: status, body }
  return { http_status: status, body_head: text.slice(0, RESULT_TEXT_CAP), truncated: text.length > RESULT_TEXT_CAP }
}

function errorText(body: Record<string, unknown> | null, text: string, status: number): string {
  const e = body?.error ?? body?.message
  if (typeof e === 'string' && e) return `HTTP ${status}: ${e.slice(0, 500)}`
  return `HTTP ${status}${text ? `: ${text.slice(0, 300)}` : ''}`
}

// Deliberate verifier deferral is distinct from a transport timeout. Scope it
// to the runner's validated target name, never a name supplied by the response.
const VERIFIER_TARGET = 'personality-source-verify'
const VERIFIER_DEFERRED_REASON = 'verifier_deadline_deferred'
const VERIFIER_MAX_BATCH = 20

function verifierCount(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= VERIFIER_MAX_BATCH
}

function classifyVerifierDeferral(status: number, body: Record<string, unknown>): Outcome | null {
  const hasMarker = 'partial' in body || body.reason === VERIFIER_DEFERRED_REASON ||
    ('deferred' in body && body.deferred !== 0)
  if (!hasMarker) return null

  const { examined, changed, deferred, processed, tally, results } = body
  const t = tally && typeof tally === 'object' && !Array.isArray(tally)
    ? tally as Record<string, unknown>
    : null
  const deferredInResults = t?.deferred ?? 0
  if (status === 200 && body.success === false && body.partial === true &&
      body.reason === VERIFIER_DEFERRED_REASON &&
      verifierCount(examined) && verifierCount(processed) && processed === examined &&
      verifierCount(changed) && verifierCount(deferred) && deferred > 0 &&
      verifierCount(deferredInResults) && deferredInResults <= 1 &&
      deferredInResults <= deferred && changed <= examined - deferredInResults &&
      examined + deferred - deferredInResults <= VERIFIER_MAX_BATCH &&
      Array.isArray(results) && results.length === examined &&
      t && Object.values(t).every(verifierCount) &&
      Object.values(t).reduce<number>((sum, value) => sum + (value as number), 0) === examined &&
      results.filter((entry) => entry && typeof entry === 'object' && entry.state === 'deferred').length === deferredInResults) {
    // Keep only validated, bounded diagnostics; no source text or person data.
    return {
      status: 'partial', retryable: false, examined, changed,
      result: { http_status: status, body: { partial: true, reason: VERIFIER_DEFERRED_REASON,
        examined, processed, changed, deferred } },
      error: 'verifier deadline reached; remaining candidates deferred',
    }
  }
  return {
    status: 'failed', retryable: false, examined: null, changed: null,
    result: { http_status: status, reason: 'invalid_verifier_deferral' },
    error: 'invalid verifier deferral response',
  }
}

/** Classify an HTTP answer the runner received. */
export function classifyResponse(res: ResponseLike, targetFunction?: string): Outcome {
  const body = parseBody(res.bodyText)
  if (targetFunction === VERIFIER_TARGET && body) {
    const deferral = classifyVerifierDeferral(res.status, body)
    if (deferral) return deferral
  }
  const result = boundedResult(res.status, res.bodyText, body)
  const examined = body ? firstCount(body, ['items_total', 'items_processed', 'items', 'examined']) : null
  const changed = body ? firstCount(body, ['items_succeeded', 'items_processed', 'items', 'changed']) : null

  if (res.status === 504 && /IDLE_TIMEOUT/i.test(res.bodyText)) {
    return {
      status: 'partial', retryable: false, examined, changed, result,
      error: 'gateway gave up waiting (504 IDLE_TIMEOUT) - outcome unknown',
    }
  }
  if (res.status >= 500) {
    return { status: 'failed', retryable: true, examined, changed, result, error: errorText(body, res.bodyText, res.status) }
  }
  if (res.status >= 400) {
    return { status: 'failed', retryable: false, examined, changed, result, error: errorText(body, res.bodyText, res.status) }
  }
  if (res.status < 200 || res.status >= 300) {
    return { status: 'failed', retryable: false, examined, changed, result, error: `unexpected HTTP ${res.status}` }
  }
  if (body && body.success === false) {
    return { status: 'failed', retryable: false, examined, changed, result, error: errorText(body, res.bodyText, res.status) }
  }
  return { status: 'succeeded', retryable: false, examined, changed, result, error: null }
}

/** Classify a call that produced no HTTP answer. */
export function classifyThrown(err: unknown, timedOut: boolean): Outcome {
  const message = err instanceof Error ? err.message : String(err)
  if (timedOut) {
    return {
      status: 'partial', retryable: false, examined: null, changed: null, result: null,
      error: `gave up waiting for the target - outcome unknown (${message.slice(0, 200)})`,
    }
  }
  return {
    status: 'failed', retryable: true, examined: null, changed: null, result: null,
    error: `no response: ${message.slice(0, 500)}`,
  }
}

/**
 * A function name the runner may call. The URL is always
 * `${SUPABASE_URL}/functions/v1/<name>`, so the name is the only thing a job
 * payload can choose, and it carries the internal secret -- it must not be
 * able to name another host or path.
 */
export function isCallableFunctionName(name: unknown): name is string {
  return typeof name === 'string' && /^[a-z0-9][a-z0-9-]{1,62}$/.test(name) && name !== 'job-runner'
}

/**
 * How long the runner may wait for one target. Edge functions are killed at
 * the platform's wall clock (400s on paid plans), and the runner is one too,
 * so waiting longer than that only guarantees a lost answer.
 */
export const MAX_WAIT_MS = 380_000

export function waitBudgetMs(timeoutMs: unknown): number {
  const n = typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) ? timeoutMs : 120_000
  return Math.min(Math.max(n, 5_000), MAX_WAIT_MS)
}
