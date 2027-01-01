import { commitCountries } from './country-batch.ts'
import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import { commitGayOutDirect } from './gayout.ts'
import { logPipelineError } from '../_shared/pipeline-error-log.ts'
import { reportApiError } from '../_shared/report-api-error.ts'
import { rpcWithBreaker } from '../_shared/circuit-breaker.ts'
import { buildRecord } from './build-record.ts'
import { mergeSocialLinks } from './social-merge.ts'
import { combineStagingSources, type CombinationRpcClient } from './combine-sources.ts'
import {
  commitConfigForTable,
  socialColumnForTable,
  type SimpleCommitSpec,
} from '../_shared/content-registry.ts'

// ============================================================
// Pipeline Commit
// Per-target SQL batch RPCs handle atomic upsert + audit + locks.
// News is structurally different (per-job). Venues has post-commit
// organizer flagging. Everything else flows through commitSimple().
// Legacy path remains for entity types without a dedicated RPC.
// Per-type commit config (RPC name, id column, social column) lives in
// _shared/content-registry.ts — the former SIMPLE_COMMIT_TARGETS /
// SOCIAL_COLUMN maps.
// ============================================================

type SimpleCommitRow = { staging_id: string; action: string } & Record<string, string>

/**
 * Post-commit: persist normalized_data.social_links onto the committed entity
 * rows (the batch RPCs don't write the social column). Only touches rows that
 * actually carry social links — usually a handful — so the per-row search
 * trigger fires a bounded number of times, never a storm. Merges with any
 * existing value (existing non-empty links win per key, see social-merge.ts)
 * so re-ingests neither drop nor overwrite previously known links.
 */
async function persistSocialLinks(
  supabase: ReturnType<typeof getServiceClient>,
  target: string,
  rows: SimpleCommitRow[],
  idColumn: string,
): Promise<void> {
  const col = socialColumnForTable(target)
  if (!col || !rows.length) return
  const { data: sRows, error: stagingError } = await supabase
    .from('ingestion_staging')
    .select('id, normalized_data')
    .in('id', rows.map((r) => r.staging_id))
  if (stagingError) throw new Error(`social source read: ${stagingError.message}`)
  const byId = new Map<string, Record<string, unknown>>()
  for (const s of sRows ?? []) byId.set(s.id, (s.normalized_data ?? {}) as Record<string, unknown>)
  for (const r of rows) {
    const n = byId.get(r.staging_id) ?? {}
    const links = n.social_links as Record<string, string> | undefined
    if (!links || Object.keys(links).length === 0) continue
    const entityId = r[idColumn]
    if (!entityId) continue
    const { data: cur, error: currentError } = await supabase.from(target).select(col).eq('id', entityId).maybeSingle()
    if (currentError) throw new Error(`social entity read: ${currentError.message}`)
    const existing = ((cur as unknown as Record<string, unknown> | null)?.[col] as Record<string, unknown>) ?? {}
    const merged = mergeSocialLinks(existing, links)
    if (!merged) continue // no change
    const { error: updateError } = await supabase.from(target).update({ [col]: merged }).eq('id', entityId)
    if (updateError) throw new Error(`social persist: ${updateError.message}`)
  }
}

async function commitSimple(
  supabase: ReturnType<typeof getServiceClient>,
  target: string,
  cfg: SimpleCommitSpec,
  ctx: { batchSize: number; pipelineRunId?: string },
  req: Request,
): Promise<Response> {
  const commit = (limit: number) => rpcWithBreaker<SimpleCommitRow[]>(
    supabase, `rpc.${cfg.rpc}`, cfg.rpc, {
      p_limit: limit,
      ...(cfg.passPipelineRunId ? { p_pipeline_run_id: ctx.pipelineRunId ?? null } : {}),
    },
  )
  const { data, error, circuitOpen } = target === 'countries'
    ? await commitCountries(ctx.batchSize, commit)
    : await commit(ctx.batchSize)
  const rows = data ?? []
  // Only acknowledge earlier successful country RPCs; the failing chunk is
  // unconfirmed and is deliberately not counted. Preserve the error status.
  if (target === 'countries' && rows.length && (error || circuitOpen)) {
    const inserted = rows.filter((row) => row.action === 'inserted').length
    const updated = rows.filter((row) => row.action === 'updated').length
    return jsonResponse({
      success: false,
      partial: true,
      error: error?.message ?? 'Country commit circuit opened',
      ...(circuitOpen ? { circuit_open: true, retry: true } : {}),
      items: rows.length,
      items_processed: rows.length,
      items_succeeded: inserted + updated,
      items_failed: rows.filter((row) => row.action === 'error' || row.action === 'rejected').length,
      inserted, updated, target,
    }, circuitOpen ? 503 : 500, req)
  }
  if (circuitOpen) {
    return jsonResponse({ success: false, error: error?.message, circuit_open: true, retry: true }, 503, req)
  }
  if (error) return errorResponse(`commit fn: ${error.message}`, 500, req)
  await persistSocialLinks(supabase, target, rows, cfg.idColumn)
  const inserted = rows.filter((r) => r.action === 'inserted').length
  const updated  = rows.filter((r) => r.action === 'updated').length
  const errorsCt = rows.filter((r) => r.action === 'error' || r.action === 'rejected').length
  return jsonResponse({
    success: true,
    items: rows.length,
    items_processed: rows.length,
    items_succeeded: inserted + updated,
    items_failed: errorsCt,
    inserted, updated,
    target,
  }, 200, req)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const _auth = await requireInternalOrAdmin(req, getServiceClient()); if (_auth instanceof Response) return _auth
  const supabase = getServiceClient()

  try {
    const body = await req.json().catch(() => ({}))
    const pipelineRunId = body.pipeline_run_id as string
    const targetTable   = body.targetTable as string | undefined
    const strategy      = (body.strategy as string) || 'upsert'
    const conflictKey   = body.conflictKey as string | undefined
    const batchSize     = body.source_scope === 'gayout'
      ? Math.max(1, Math.min(Deno.env.get('SUPABASE_DB_URL') ? 10 : 2, Number(body.batch_size) || 2)) : body.batch_size || 50
    const dryRun        = body.dry_run || false

    // Decide fast path: if all work is for venues, use the SQL batch fn.
    const resolvedTarget = targetTable ?? await detectTarget(supabase, pipelineRunId)

    // No target resolvable (e.g. a DAG commit node whose run has no pending
    // staging rows left). Bail out instead of falling through to the legacy
    // path — an unfiltered legacy query would grab the GLOBAL oldest pending
    // rows of ANY entity type and feed them to buildRecord, which rejected
    // thousands of marketplace backlog rows with schema errors (2026-07).
    if (!resolvedTarget) {
      return jsonResponse({ success: true, items: 0, message: 'nothing to commit' }, 200, req)
    }

    // Combine corroborating sources for already-matched records before any
    // commit path. Conflicts gate every contributing row in one transaction.
    if (!dryRun && body.source_scope !== 'gayout') await combineStagingSources(supabase as unknown as CombinationRpcClient, resolvedTarget, pipelineRunId, batchSize)

    // Registry commit config for the resolved target table (exact-table match —
    // unknown tables fall through to the legacy path below, unchanged).
    if (body.source_scope === 'gayout' && !dryRun) {
      if (!pipelineRunId || !['venues', 'organizations', 'events'].includes(resolvedTarget)) return errorResponse('GayOut run and target required', 400, req)
      const connectionString = Deno.env.get('SUPABASE_DB_URL')
      let rows
      if (connectionString) {
        rows = await commitGayOutDirect(connectionString, pipelineRunId, resolvedTarget, batchSize)
      } else {
        await combineStagingSources(supabase as unknown as CombinationRpcClient, resolvedTarget, pipelineRunId, batchSize)
        const { data, error } = await supabase.rpc('commit_gayout_staging_batch', {
          p_run: pipelineRunId, p_target: resolvedTarget, p_limit: batchSize,
        })
        if (error) return errorResponse(error.message, 500, req)
        rows = data || []
      }
      const inserted = rows.filter((r: { action: string }) => r.action === 'inserted').length
      const updated = rows.filter((r: { action: string }) => r.action === 'updated').length
      return jsonResponse({ success: true, items: rows.length, items_processed: rows.length,
        items_succeeded: inserted + updated, items_failed: rows.filter((r: { action: string }) => ['rejected', 'error'].includes(r.action)).length,
        items_review: rows.filter((r: { action: string }) => r.action === 'review').length, inserted, updated, target: resolvedTarget }, 200, req)
    }

    const targetCommit = commitConfigForTable(resolvedTarget)?.commit

    if (resolvedTarget === 'venues' && !dryRun) {
      // Run the standard simple commit, then post-process for organizer flagging.
      const cfg = targetCommit as SimpleCommitSpec
      const args = { p_limit: batchSize }
      const { data, error, circuitOpen } = await rpcWithBreaker<SimpleCommitRow[]>(
        supabase, `rpc.${cfg.rpc}`, cfg.rpc, args,
      )
      if (circuitOpen) return jsonResponse({ success: false, error: error?.message, circuit_open: true, retry: true }, 503, req)
      if (error) return errorResponse(`commit fn: ${error.message}`, 500, req)
      const rows = data ?? []
      const inserted = rows.filter((r) => r.action === 'inserted').length
      const updated  = rows.filter((r) => r.action === 'updated').length

      // Post-commit: flag venues from social/community submissions where
      // normalized_data.is_organizer=true. Read staging back to find them.
      if (rows.length) {
        const stagingIds = rows.map((r) => r.staging_id)
        const { data: orgRows } = await supabase
          .from('ingestion_staging')
          .select('id, normalized_data')
          .in('id', stagingIds)
        const stagingById = new Map<string, Record<string, unknown>>()
        for (const s of orgRows ?? []) stagingById.set(s.id, (s.normalized_data ?? {}) as Record<string, unknown>)
        const organizerUpdates = rows.filter((r) => {
          const n = stagingById.get(r.staging_id) ?? {}
          return n.is_organizer === true
        })
        for (const r of organizerUpdates) {
          const n = stagingById.get(r.staging_id) ?? {}
          await supabase
            .from('venues')
            .update({
              is_organizer: true,
              organizer_handles: (n.organizer_handles as Record<string, unknown>) ?? null,
            })
            .eq('id', r.venue_id)
        }
      }

      await persistSocialLinks(supabase, 'venues', rows, 'venue_id')

      return jsonResponse({
        success: true,
        items: rows.length,
        items_processed: rows.length,
        items_succeeded: rows.length,
        inserted, updated,
      }, 200, req)
    }

    // Standard simple targets: countries, cities, personalities, events,
    // queer_villages, marketplace_listings — all go through commitSimple.
    if (targetCommit?.kind === 'simple' && !dryRun && resolvedTarget !== 'venues') {
      return commitSimple(
        supabase,
        resolvedTarget,
        targetCommit,
        { batchSize, pipelineRunId },
        req,
      )
    }

    if (targetCommit?.kind === 'news_per_job' && !dryRun) {
      // Find unique job_ids in this batch and commit per-job via news RPC.
      //
      // The ORDER is load-bearing. `disposition` stays
      // 'pending' on any row the RPC skips (already-committed fingerprint, or a
      // row awaiting human review), so the pending pool only ever grows: it
      // reached 1,803 rows going back to 2026-07-14 — the very day the review
      // gate was added — with 441 from that one day. An UNORDERED limit(50)
      // returns the oldest of those, so every hour we handed the RPC the same
      // three-week-old job_ids, it skipped all of them, committed 0, and left
      // them pending to be picked again next hour. Freshly approved articles
      // sat behind that wall and never committed at all.
      //
      // Newest-first guarantees new articles are always inside the window. The
      // stale backlog stops being drained by this path, but it was never being
      // drained — it was only blocking.
      const jobQuery = supabase
        .from('ingestion_staging')
        .select('job_id')
        .eq('target_table', 'news_articles')
        .eq('disposition', 'pending')
        .order('created_at', { ascending: false })
        .limit(50)
      const { data: jobRows, error: jobErr } = await jobQuery
      if (jobErr) return errorResponse(`load jobs: ${jobErr.message}`, 500, req)
      const jobIds = Array.from(new Set((jobRows ?? []).map((r: { job_id: string }) => r.job_id)))
      if (jobIds.length === 0) {
        return jsonResponse({ success: true, items: 0, message: 'no pending news to commit' }, 200, req)
      }
      let totalInserted = 0, totalUpdated = 0, totalSkipped = 0, totalErrors = 0
      let _circuitTripped = 0
      for (const jid of jobIds) {
        const { data, error, circuitOpen } = await rpcWithBreaker<unknown>(
          supabase, 'rpc.news_commit_staging_batch', 'news_commit_staging_batch',
          { p_job_id: jid, p_pipeline_run_id: pipelineRunId ?? null, p_limit: batchSize },
        )
        if (circuitOpen) { _circuitTripped++; continue }
        if (error) { console.error(`news_commit ${jid}:`, error.message); totalErrors++; continue }
        const row = Array.isArray(data) ? data[0] : data
        totalInserted += row?.inserted ?? 0
        totalUpdated  += row?.updated ?? 0
        totalSkipped  += row?.skipped ?? 0
        totalErrors   += row?.errors ?? 0
      }
      return jsonResponse({
        success: true,
        items: totalInserted + totalUpdated,
        items_processed: totalInserted + totalUpdated + totalSkipped + totalErrors,
        items_succeeded: totalInserted + totalUpdated,
        items_failed: totalErrors,
        inserted: totalInserted, updated: totalUpdated,
        skipped: totalSkipped, errors: totalErrors,
      }, 200, req)
    }

    if (resolvedTarget === 'queer_villages' && !dryRun) {
      const { data, error, circuitOpen } = await rpcWithBreaker<Array<{ staging_id: string, village_id: string, action: string }>>(
        supabase, 'rpc.commit_village_staging_batch', 'commit_village_staging_batch', { p_limit: batchSize },
      )
      if (circuitOpen) return jsonResponse({ success: false, error: error?.message, circuit_open: true, retry: true }, 503, req)
      if (error) return errorResponse(`commit fn: ${error.message}`, 500, req)
      const rows = (data ?? []) as Array<{ staging_id: string, village_id: string, action: string }>
      const inserted = rows.filter((r) => r.action === 'inserted').length
      const updated  = rows.filter((r) => r.action === 'updated').length
      return jsonResponse({
        success: true, items: rows.length,
        items_processed: rows.length, items_succeeded: rows.length,
        inserted, updated,
      }, 200, req)
    }

    // ---- Legacy non-venue path ----
    // Idempotency: select target_record_id + idempotency_key so we can SKIP
    // items that were already committed in a prior partial run. Without this,
    // a retry after a mid-batch failure can re-insert the same record.
    // Always scope the legacy path: to the resolved target table (never let it
    // pick up rows belonging to tables that have dedicated commit RPCs above)
    // and to the pipeline run when one is given.
    let query = supabase
      .from('ingestion_staging')
      .select('id, normalized_data, enriched_data, target_table, entity_type, source_type, raw_data, target_record_id, idempotency_key, source_name, dedup_match_id')
      .in('disposition', ['pending', 'approved'])
      .in('dedup_status', ['unique', 'pending', 'duplicate', 'merge_candidate'])
      .eq('ai_validation_status', 'approved')
      .or('review_status.is.null,review_status.in.(auto,approved)')
      .eq('target_table', resolvedTarget)
      .order('created_at', { ascending: true })
      .limit(batchSize)

    if (pipelineRunId) query = query.eq('pipeline_run_id', pipelineRunId)

    const { data: items, error } = await query
    if (error) return errorResponse(`load: ${error.message}`, 500, req)
    if (!items || items.length === 0) {
      return jsonResponse({ success: true, items: 0, message: 'nothing to commit' }, 200, req)
    }

    let committed = 0, skipped = 0, errors = 0

    for (const item of items) {
      try {
        const table = item.target_table || targetTable
        if (!table) { skipped++; continue }

        // Idempotency checkpoint: a partial-failure retry must not re-insert
        // an item that already has a target_record_id from an earlier run.
        if (item.target_record_id) {
          await supabase.from('ingestion_staging').update({
            disposition: 'committed',
            processed_at: new Date().toISOString(),
            updated_at:   new Date().toISOString(),
          }).eq('id', item.id)
          skipped++
          continue
        }

        // Secondary idempotency: if staging update failed after a successful
        // insert on a prior attempt, target_record_id is null but the row
        // exists in the target table. Check via idempotency_key to avoid dupes.
        if (item.idempotency_key) {
          const { count } = await supabase
            .from('ingestion_staging')
            .select('id', { count: 'exact', head: true })
            .eq('idempotency_key', item.idempotency_key)
            .eq('disposition', 'committed')
            .neq('id', item.id)
          if (count && count > 0) {
            await supabase.from('ingestion_staging').update({
              disposition: 'committed',
              processed_at: new Date().toISOString(),
              error_message: 'idempotency_key already committed by sibling row',
            }).eq('id', item.id)
            skipped++
            continue
          }
        }

        if (item.dedup_match_id) {
          if (dryRun) { committed++; continue }
          const rpc = supabase as unknown as { rpc(name: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { message: string } | null }> }
          const result = await rpc.rpc('commit_matched_source_gaps', { p_staging_id: item.id })
          if (result.error) throw new Error(`matched gap commit: ${result.error.message}`)
          if ((result.data as { action?: string })?.action === 'skipped') skipped++
          else committed++
          continue
        }

        const normalized = (item.normalized_data ?? {}) as Record<string, unknown>
        const enriched   = (item.enriched_data ?? {}) as Record<string, unknown>
        const record     = buildRecord(table, normalized, enriched, item.entity_type)

        if (dryRun) { committed++; continue }

        const q = supabase.from(table)
        const result = (strategy === 'upsert' && conflictKey)
          ? await q.upsert(record, { onConflict: conflictKey }).select('id').single()
          : await q.insert(record).select('id').single()
        if (result.error) throw new Error(`${table}: ${result.error.message}`)

        await supabase.from('ingestion_staging').update({
          disposition:      'committed',
          target_record_id: result.data?.id ?? null,
          processed_at:     new Date().toISOString(),
          updated_at:       new Date().toISOString(),
        }).eq('id', item.id)

        await supabase.from('ingestion_events').insert({
          staging_id: item.id,
          stage:      'commit',
          new_status: 'committed',
          actor:      'pipeline-commit',
          payload:    { target_table: table, record_id: result.data?.id },
        })

        committed++
      } catch (e) {
        console.error(`commit ${item.id}:`, (e as Error).message)
        await supabase.from('ingestion_staging').update({
          error_message: `commit: ${(e as Error).message}`,
          disposition:   'rejected',
          updated_at:    new Date().toISOString(),
        }).eq('id', item.id)
        await supabase.from('ingestion_events').insert({
          staging_id: item.id, stage: 'commit', new_status: 'rejected',
          actor: 'pipeline-commit', payload: { error: (e as Error).message },
        })
        errors++
      }
    }

    return jsonResponse({
      success: true,
      items: committed,
      items_total: items.length,
      items_processed: committed + skipped + errors,
      items_succeeded: committed,
      items_failed: errors,
      items_skipped: skipped,
      dry_run: dryRun,
    }, 200, req)
  } catch (error) {
    console.error('pipeline-commit:', error)
    await logPipelineError(supabase, 'pipeline-commit', error, { severity: 'fatal' })
    reportApiError('pipeline-commit', error, { endpoint: '/functions/v1/pipeline-commit' })
    return errorResponse((error as Error).message, 500, req)
  }
})

async function detectTarget(supabase: ReturnType<typeof getServiceClient>, runId?: string): Promise<string | null> {
  const q = supabase
    .from('ingestion_staging')
    .select('target_table', { count: 'exact' })
    .eq('disposition', 'pending')
    .limit(1)
  if (runId) q.eq('pipeline_run_id', runId)
  const { data } = await q
  return data?.[0]?.target_table ?? null
}
