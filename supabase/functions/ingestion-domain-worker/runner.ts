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
