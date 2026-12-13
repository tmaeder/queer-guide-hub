export interface DomainStage { name: string; endpoint?: string; body?: Record<string, unknown> }
export interface StageOutcome { [key: string]: unknown }
export interface DomainResult {
  stages: Record<string, StageOutcome>; nextStage: number; more: boolean;
  error: string | null; deferred: boolean; examined: number; changed: number
}
const DEFERRED = ['circuit_tripped', 'cap_skipped', 'evidence_deferred', 'jev_budget_deferred', 'worker_deferred']
export async function runDomainStages(
  stages: readonly DomainStage[], startStage: number,
  invoke: (stage: DomainStage, timeoutMs: number) => Promise<StageOutcome>,
  now: () => number = Date.now,
): Promise<DomainResult> {
  if (!Number.isInteger(startStage) || startStage < 0 || startStage >= stages.length) throw new Error('invalid_stage_cursor')
  const deadline = now() + 55_000
  const result: DomainResult = { stages: {}, nextStage: startStage, more: false, error: null, deferred: false, examined: 0, changed: 0 }
  for (let i = startStage; i < stages.length; i++) {
    const stage = stages[i]
    const remaining = deadline - now()
    if (remaining < 15_000) { result.more = true; result.nextStage = i; return result }
    try {
      const response = await invoke(stage, Math.min(30_000, remaining - 5_000))
      result.stages[stage.name] = response
      result.examined += Number(response.items_processed ?? response.items_examined ?? response.items ?? 0) || 0
      result.changed += Number(response.items_succeeded ?? response.items_changed ?? 0) || 0
      if (response.success === false || Number(response.items_failed ?? response.failed ?? 0) > 0) throw new Error(`${stage.name}: ${response.error ?? 'stage reported failures'}`)
      if (response.message === 'daily_cap_reached' || DEFERRED.some(key => Number(response[key] ?? 0) > 0)) {
        result.deferred = true; result.more = true; result.nextStage = i; return result
      }
    } catch (error) {
      result.error = error instanceof Error ? error.message : 'stage_failed'
      result.stages[stage.name] = { ...result.stages[stage.name], error: result.error }
      result.nextStage = i; return result
    }
  }
  result.nextStage = 0
  return result
}

// Timeouts, lock waits and gateway errors say the attempt ran out of time, not
// that the cohort is bad. The queue still retries the cohort with backoff, but
// the automation run is recorded `partial`, which never counts toward
// auto-pause: three of these in a row paused event_ingestion_queue on
// 2026-12-13 after 4,659 successes in ten days.
const TRANSIENT = /statement timeout|signal timed out|timeouterror|lock_not_available|could not obtain lock|deadlock detected|lease_expired_or_paused|HTTP 50[234]\b|HTTP 546\b/i
export function isTransientStageError(message: string | null | undefined): boolean {
  return !!message && TRANSIENT.test(message)
}

/** Leave the worker 2s to report a timeout before its own stage budget ends. */
export function sqlStageTimeoutMs(stageBudgetMs: number): number {
  return Math.max(8_000, Math.min(28_000, Math.floor(stageBudgetMs) - 2_000))
}
