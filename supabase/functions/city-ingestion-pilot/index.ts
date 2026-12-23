import { getServiceClient, requireInternalOrAdmin, jsonResponse, errorResponse, corsResponse } from '../_shared/supabase-client.ts'
import { finalizeAutomationRun } from '../ingestion-domain-worker/automation-run.ts'
import { runCityStages } from './runner.ts'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  if (req.method !== 'POST') return errorResponse('method_not_allowed', 405, req)
  const db = getServiceClient()
  const auth = await requireInternalOrAdmin(req, db)
  if (auth instanceof Response) return auth
  const startedAt = new Date()
  try {
    const { data, error } = await db.rpc('claim_city_ingestion_pilot')
    if (error) throw new Error(`claim: ${error.message}`)
    const lease = data?.[0] as { lease_token: string; generation: number } | undefined
    if (!lease) return jsonResponse({ success: true, skipped: 'no_due_work' }, 200, req)
    const result = await runCityStages(async (stage, timeoutMs) => {
      if (stage.name === 'commit') {
        const { data, error } = await db.rpc('commit_city_ingestion_pilot', { p_lease_token: lease.lease_token })
        if (error) throw new Error(`commit: ${error.message}`)
        return data
      }
      // Recheck the lease before each network stage; never continue after replacement.
      const { data: valid, error: leaseError } = await db.rpc('city_ingestion_pilot_lease_valid', { p_lease_token: lease.lease_token })
      if (leaseError || !valid) throw new Error('lease_expired_or_paused')
      const response = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/${stage.endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-internal-secret': Deno.env.get('INTERNAL_INVOKE_SECRET')! },
        body: JSON.stringify(stage.body),
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!response.ok) { await response.body?.cancel(); throw new Error(`${stage.name}: HTTP ${response.status}`) }
      return await response.json()
    })
    const { error: finishError } = await db.rpc('finish_city_ingestion_pilot', {
      p_lease_token: lease.lease_token, p_generation: lease.generation,
      p_summary: result.stages, p_error: result.error, p_more: result.more,
    })
    if (finishError) throw new Error(`finish: ${finishError.message}`)
    await finalizeAutomationRun(req, db, {
      slug: 'city_ingestion_pilot', status: result.error ? 'error' : result.more ? 'partial' : 'success',
      startedAt, itemsExamined: result.examined, itemsChanged: result.changed,
      summary: { stages: result.stages, more: result.more }, error: result.error ?? undefined,
    })
    return jsonResponse({ success: !result.error, ...result }, result.error ? 502 : 200, req)
  } catch (error) {
    console.error('city-ingestion-pilot:', error)
    // A crashed worker leaves its lease for the recovery tick. It cannot lose work.
    await finalizeAutomationRun(req, db, {
      slug: 'city_ingestion_pilot', status: 'error', startedAt,
      error: error instanceof Error ? error.message : 'pilot_failed',
    })
    return errorResponse('city_ingestion_pilot_failed', 500, req)
  }
})
