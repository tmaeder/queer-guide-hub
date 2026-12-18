import { classifyPublicProduct } from './jev.ts'
import type { getServiceClient } from '../_shared/supabase-client.ts'
import { projectPublicSource, PUBLIC_MARKETPLACE_SOURCES } from '../_shared/jev-pipeline-judgments.ts'
import { JevBudgetDeferred, JevBudgetError, JevProviderError } from '../_shared/jev-client.ts'

// Re-run legacy rows the old classifier left parked: legacy_cf_validated_v2
// answered "not relevant", but the row was routed to review and nothing ever
// decided it. Only the Jev classifier judges them, and only for sources whose
// public text may be sent to it (PUBLIC_MARKETPLACE_SOURCES). There is no
// legacy fallback: a row Jev cannot judge is marked skipped, never re-asked.
// The caller (api_private.enqueue_marketplace_reclassify) picks the row ids;
// the candidates RPC re-checks every condition per id.

type Db = ReturnType<typeof getServiceClient>

export interface ReclassifyOptions {
  ids: string[]
  maxJev: number
  dryRun: boolean
  threshold: number
  aggregatorThreshold: number
  aggregatorSources: string[]
  apiKey: string
  deadlineMs: number
}

type Candidate = { id: string; entity_type: string; source_name: string | null; raw_data: unknown; normalized_data: unknown; updated_at: string }

export async function runLegacyReclassify(db: Db, o: ReclassifyOptions): Promise<{ status: number; body: Record<string, unknown> }> {
  const { data, error } = await db.rpc('marketplace_relevance_reclassify_candidates', {
    p_ids: o.ids, p_source_names: [...PUBLIC_MARKETPLACE_SOURCES],
  })
  if (error) return { status: 500, body: { success: false, error: error.message } }
  const items = (data ?? []) as Candidate[]
  let approved = 0, rejected = 0, review = 0, skipped = 0, stale = 0, failed = 0, jevUsed = 0, capSkipped = 0, deferred = 0
  let providerFailure: string | null = null
  const previews: unknown[] = []
  const record = async (item: Candidate, classification: Record<string, unknown>, decision: string) => {
    const saved = await db.rpc('record_marketplace_relevance_reclassify', {
      p_staging_id: item.id, p_expected_updated_at: item.updated_at, p_classification: classification, p_decision: decision,
    })
    if (saved.error) throw new Error('relevance_persistence_unavailable')
    return saved.data === true
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (Date.now() > o.deadlineMs) { deferred = items.length - i; break }
    try {
      const projection = projectPublicSource(item as unknown as Record<string, unknown>)
      if (!projection.evidence || projection.evidence.entity_type !== 'marketplace') {
        if (o.dryRun) { skipped++; continue }
        if (await record(item, { reason: projection.reason ?? 'no_evidence' }, 'skip')) skipped++
        else stale++
        continue
      }
      if (jevUsed >= o.maxJev) { capSkipped++; continue }
      jevUsed++
      const result = await classifyPublicProduct(db, projection.evidence.original, o.apiKey, o.dryRun)
      const source = item.source_name ?? ''
      const effectiveThreshold = o.aggregatorSources.includes(source) ? o.aggregatorThreshold : o.threshold
      const decision = result.judgment.route === 'approve' && result.judgment.score < effectiveThreshold ? 'review' : result.judgment.route
      const classification = { ...result.classification, source_updated_at: item.updated_at,
        ...(decision === 'review' ? { lgbti_relevant: null, routing_decision: 'review' } : {}) }
      if (o.dryRun) { previews.push({ staging_id: item.id, decision, score: result.judgment.score }); continue }
      if (!await record(item, classification, decision)) { stale++; continue }
      if (decision === 'reject') rejected++
      else if (decision === 'review') review++
      else approved++
    } catch (err) {
      if (err instanceof JevBudgetDeferred) { deferred = items.length - i; break }
      failed++
      providerFailure = err instanceof JevProviderError ? `jev_http_${err.status}`
        : err instanceof JevBudgetError ? 'jev_accounting_unavailable'
        : (err as Error).message === 'relevance_persistence_unavailable' ? 'relevance_persistence_unavailable' : 'jev_evaluation_failed'
      break
    }
  }
  const handled = approved + rejected + review + skipped
  return {
    status: providerFailure ? 503 : 200,
    body: {
      success: !providerFailure, mode: 'reclassify_legacy', items: handled, items_processed: handled, items_total: items.length,
      items_succeeded: handled, items_failed: failed,
      approved, rejected, review, skipped, stale, failed, jev_used: jevUsed, cap_skipped: capSkipped, deferred,
      ...(o.dryRun ? { previews } : {}), ...(providerFailure ? { error: providerFailure } : {}), dry_run: o.dryRun,
    },
  }
}
