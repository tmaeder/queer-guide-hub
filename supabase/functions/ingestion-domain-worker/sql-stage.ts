import postgres from 'npm:postgres@3.4.5'
import { sqlStageTimeoutMs } from './runner.ts'

/**
 * Run one SQL stage (commit, commit_backlog, propagate) over a direct
 * connection so it gets the stage's own time budget.
 *
 * Through PostgREST the call inherits service_role's 8s statement_timeout.
 * A two-row event commit resolves the city (0.6-4.7s measured cold), fires
 * ~50 event triggers and the staging update triggers, so under load it ran
 * past 8s and the same cohort failed three times in a row: the cause of the
 * event, venue and marketplace queue auto-pauses (2026-12-04..13). The
 * pipeline-commit GayOut path uses the same pattern.
 */
export async function runSqlStageDirect(
  connectionString: string, leaseToken: string, stage: string, timeoutMs: number,
): Promise<Record<string, unknown>> {
  const client = postgres(connectionString, { max: 1, prepare: false, connect_timeout: 10,
    idle_timeout: 5, max_lifetime: 60, ssl: 'require' })
  try {
    return await client.begin(async tx => {
      await tx`set local role service_role`
      await tx`select set_config('request.jwt.claim.role', 'service_role', true), set_config('request.jwt.claims', '{"role":"service_role"}', true)`
      await tx`select set_config('statement_timeout', ${String(sqlStageTimeoutMs(timeoutMs))}, true)`
      await tx`set local idle_in_transaction_session_timeout = '15s'`
      const rows = await tx`select public.run_ingestion_domain_sql_stage(${leaseToken}::uuid, ${stage}::text) as data`
      return rows[0].data as Record<string, unknown>
    })
  } finally {
    await client.end({ timeout: 5 })
  }
}
