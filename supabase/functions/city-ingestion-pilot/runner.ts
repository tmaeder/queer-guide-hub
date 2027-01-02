// Deployed since 2026-11 without source in the repo; committed 2026-12-23 from
// the live v11 bundle. Change: dedup batch 20 -> 8. Each stage gets at most
// 30 s, and a city dedup item costs one candidate RPC (0.35-1.9 s after the
// 99991798035326 bbox fix) plus an embedding and a semantic lookup. On
// 2026-12-23 a batch of 20 hit the 30 s abort, the queue counted it as an error
// and backed off 30 minutes, so 20 rows moved per half hour against 1,824
// waiting GeoNames rows.
export const CITY_STAGES = [
  { name: 'normalize', endpoint: 'pipeline-normalize', body: { targetTable: 'cities', batch_size: 20 } },
  { name: 'validate', endpoint: 'pipeline-validate', body: { targetTable: 'cities', batch_size: 20 } },
  { name: 'dedup', endpoint: 'pipeline-deduplicate', body: { targetTable: 'cities', batch_size: 8 } },
  { name: 'review', endpoint: 'pipeline-review-gate', body: { targetTable: 'cities', entityType: 'city', batch_size: 20 } },
  { name: 'commit', endpoint: null, body: {} },
] as const

export type CityStage = typeof CITY_STAGES[number]
export interface StageResult { [key: string]: unknown }
export interface PilotResult {
  stages: Record<string, StageResult>
  more: boolean
  error: string | null
  examined: number
  changed: number
}

// Each stage owns its own transaction. A failed gate stops downstream work.
// Do not pass pipeline_run_id: the outbox also recovers rows from dead runs.
export async function runCityStages(
  invoke: (stage: CityStage, timeoutMs: number) => Promise<StageResult>,
  now: () => number = Date.now,
): Promise<PilotResult> {
  const deadline = now() + 55_000
  const result: PilotResult = { stages: {}, more: false, error: null, examined: 0, changed: 0 }
  for (const stage of CITY_STAGES) {
    const remaining = deadline - now()
    if (remaining < 15_000) { result.more = true; break }
    try {
      const response = await invoke(stage, Math.min(30_000, remaining - 5_000))
      result.stages[stage.name] = response
      result.examined += Number(response.items_processed ?? response.items ?? 0) || 0
      result.changed += Number(response.items_succeeded ?? response.items_changed ?? 0) || 0
      if (response.success === false || Number(response.items_failed ?? response.failed ?? 0) > 0) {
        throw new Error(`${stage.name}: stage reported failures`)
      }
      // The SQL commit stops on its time budget. Terminal rows do not wake the queue.
      if (stage.name === 'commit' && Number(response.items_succeeded) > 0) result.more = true
    } catch (error) {
      result.error = error instanceof Error ? error.message : 'stage_failed'
      result.stages[stage.name] = { ...result.stages[stage.name], error: result.error }
      break
    }
  }
  return result
}
