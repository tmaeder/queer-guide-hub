import { getServiceClient, requireInternalOrAdmin, corsResponse, errorResponse, jsonResponse } from '../_shared/supabase-client.ts'
import { finalizeAutomationRun, type AutomationRunStatus } from './automation-run.ts'
import { runDomainStages, isTransientStageError, type DomainStage, type DomainResult } from './runner.ts'
import { runSqlStageDirect } from './sql-stage.ts'
import { finalizeQueueWithRetry, QueueFinalizationError } from './finalization.ts'

const ENDPOINTS = new Set(['pipeline-normalize', 'pipeline-validate', 'pipeline-deduplicate', 'pipeline-quality-score', 'pipeline-review-gate', 'marketplace-relevance'])
const runStatus = (error: string | null): AutomationRunStatus => !error ? 'success' : isTransientStageError(error) ? 'partial' : 'error'
interface Claim { domain: string; parent_slug: string; target_table: string; lease_token: string; staging_ids: string[]; stage_cursor: number; stages: DomainStage[] }
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  if (req.method !== 'POST') return errorResponse('method_not_allowed', 405, req)
  const db = getServiceClient()
  const auth = await requireInternalOrAdmin(req, db)
  if (auth instanceof Response) return auth
  let claim: Claim | undefined
  let result: DomainResult | undefined
  const startedAt = new Date()
  try {
    const { data, error } = await db.rpc('claim_ingestion_domain_queue')
    if (error) throw new Error(`claim: ${error.message}`)
    claim = data?.[0] as Claim | undefined
    if (!claim) return jsonResponse({ success: true, skipped: 'no_due_work' }, 200, req)
    const lease = claim
    result = await runDomainStages(lease.stages, lease.stage_cursor, async (stage, timeoutMs) => {
      const { data: valid, error: leaseError } = await db.rpc('ingestion_domain_lease_valid', { p_lease_token: lease.lease_token })
      if (leaseError || !valid) throw new Error('lease_expired_or_paused')
      if (!stage.endpoint) {
        const dbUrl = Deno.env.get('SUPABASE_DB_URL')
        if (dbUrl) {
          try { return await runSqlStageDirect(dbUrl, lease.lease_token, stage.name, timeoutMs) }
          catch (error) {
            // A database error is the stage's answer; a connection failure is
            // not, so that one falls back to the PostgREST path below.
            if (error && typeof error === 'object' && 'severity' in error) {
              throw new Error(`${stage.name}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
            }
            console.error(`ingestion-domain-worker: direct SQL stage unavailable, using RPC: ${error}`)
          }
        }
        const { data, error } = await db.rpc('run_ingestion_domain_sql_stage', { p_lease_token: lease.lease_token, p_stage: stage.name })
        if (error) throw new Error(`${stage.name}: ${error.message}`)
        return data
      }
      if (!ENDPOINTS.has(stage.endpoint)) throw new Error('unsupported_stage_endpoint')
      const response = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/${stage.endpoint}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-internal-secret': Deno.env.get('INTERNAL_INVOKE_SECRET')! },
        body: JSON.stringify({ ...stage.body, targetTable: lease.target_table, staging_ids: lease.staging_ids, batch_size: lease.staging_ids.length }),
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!response.ok) { await response.body?.cancel(); throw new Error(`${stage.name}: HTTP ${response.status}`) }
      return await response.json()
    })
    const finishArgs = {
      p_lease_token: lease.lease_token, p_next_stage: result.nextStage,
      p_more: result.more, p_error: result.error, p_deferred: result.deferred, p_summary: result.stages,
    }
    const finalization = await finalizeQueueWithRetry(async signal =>
      await db.rpc('finish_ingestion_domain_queue', finishArgs).abortSignal(signal))
    const queue = finalization.data
    await finalizeAutomationRun(req, db, { slug: lease.parent_slug, status: runStatus(result.error), startedAt,
      itemsExamined: result.examined, itemsChanged: result.changed,
      summary: { cohort: lease.staging_ids, domain: lease.domain, stages: result.stages, next_stage: result.nextStage, more: result.more, deferred: result.deferred, queue,
        finalization: { attempts: finalization.attempts, recovered: finalization.recovered } },
      error: result.error ?? undefined })
    return jsonResponse({ success: !result.error, domain: lease.domain, ...result, queue }, result.error ? 502 : 200, req)
  } catch (error) {
    console.error('ingestion-domain-worker:', error)
    if (claim) await finalizeAutomationRun(req, db, { slug: claim.parent_slug,
      status: runStatus(error instanceof Error ? error.message : 'worker_failed'), startedAt,
      itemsExamined: result?.examined, itemsChanged: result?.changed,
      summary: { cohort: claim.staging_ids, domain: claim.domain, stages: result?.stages ?? {},
        next_stage: result?.nextStage ?? claim.stage_cursor, more: result?.more, deferred: result?.deferred,
        finalization: { pending: error instanceof QueueFinalizationError,
          attempts: error instanceof QueueFinalizationError ? error.attempts : 0,
          code: error instanceof QueueFinalizationError ? error.failure.code : undefined } },
      error: error instanceof Error ? error.message : 'worker_failed' })
    return errorResponse('ingestion_domain_worker_failed', 500, req)
  }
})
