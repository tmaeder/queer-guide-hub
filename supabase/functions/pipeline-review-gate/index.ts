import { bearadiseProgrammeHeld } from '../_shared/bearadise-programme-scope.ts'
import { parseIngestionCohort } from '../_shared/ingestion-cohort.ts'
import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import { runPipelineShadow, type JevPipelineDb } from '../_shared/jev-pipeline-shadow.ts'

const SELECTION_REVISION = '2026-10-22.actionable-verdicts-v2'

// ============================================================
// Pipeline Review Gate Node
// Routes low-confidence items to human review queue,
// auto-approves high-confidence items.
//
// Hardened: review_queue inserts use the correct schema (entity_type,
// entity_id, review_type, status, details — NOT reason/source which were
// failing silently before the swallowed `.catch(() => {})` was removed).
// On insert failure the staging row is left pending so the next run retries.
// ============================================================

Deno.serve(withErrorReporting('pipeline-review-gate', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const _auth = await requireInternalOrAdmin(req, getServiceClient()); if (_auth instanceof Response) return _auth

  const supabase = getServiceClient()

  try {
    const body = await req.json().catch(() => ({}))
    let cohort: ReturnType<typeof parseIngestionCohort>
    try { cohort = parseIngestionCohort(body) } catch { return errorResponse('invalid_ingestion_cohort', 400, req) }
    const pipelineRunId = body.pipeline_run_id as string | undefined
    const entityType = body.entityType as string | undefined
    const minConfidence = body.minConfidence ?? 0.7
    const autoApproveAbove = body.autoApproveAbove ?? 0.9
    // Sweep mode (cron): re-gate rows already stuck in pending_review across
    // all runs, so items that gained an LLM verdict after being queued drain
    // without a human. Bigger default batch, never scoped to a pipeline run.
    const sweep = body.sweep === true
    const batchSize = body.batch_size || (sweep ? 200 : 50)
    const dryRun = body.dry_run || false
    // Authenticated bounded live canary: no reconciliation or source writes.
    // The caller cannot choose a budget account; this always uses validation.
    const shadowOnly = body.jev_shadow_only === true
    // Social pipeline forces every row through human review. Set via the
    // node config { "force_review": true } in pipeline_definitions.
    const forceReview = body.force_review === true

    let staleReviewsReconciled = 0
    if (!dryRun && !shadowOnly && !cohort) {
      const { data: reconciliation, error: reconciliationError } = await supabase.rpc('reconcile_staging_gate_reviews', {
        p_staging_id: null, p_batch: 500, p_dry_run: false,
      })
      if (reconciliationError) return errorResponse(`Failed to reconcile completed gate reviews: ${reconciliationError.message}`, 500, req)
      staleReviewsReconciled = reconciliation?.reviews_reconciled ?? 0
    }

    if (cohort && !dryRun && !shadowOnly) {
      for (const id of cohort.ids) {
        const { data: reconciliation, error: reconciliationError } = await supabase.rpc('reconcile_staging_gate_reviews', { p_staging_id: id, p_batch: 1, p_dry_run: false })
        if (reconciliationError) return errorResponse('cohort_reconciliation_failed', 500, req)
        staleReviewsReconciled += reconciliation?.reviews_reconciled ?? 0
      }
    }

    // Filter actionable verdicts before limiting. Unchanged manual-review news
    // otherwise occupies every old-first batch and starves newer ready verdicts.
    const { data, error } = await supabase.rpc(cohort ? 'pipeline_review_gate_candidates_cohort' : 'pipeline_review_gate_candidates', {
      ...(cohort ? { p_target_table: cohort.targetTable, p_staging_ids: cohort.ids } : {}),
      p_batch_size: batchSize, p_entity_type: entityType ?? null,
      p_pipeline_run_id: pipelineRunId ?? null, p_sweep: sweep, p_force_review: forceReview,
    })
    if (error) return errorResponse(`Failed to load items: ${error.message}`, 500, req)
    const items = data as Array<{
      id: string; ai_confidence_score: number | null; ai_validation_status: string;
      review_status: string; enriched_data: Record<string, unknown> | null;
      target_table: string | null; source_name: string | null; entity_type: string | null;
    }> | null
    if (!items || items.length === 0) {
      return jsonResponse({ success: true, selection_revision: SELECTION_REVISION, stale_reviews_reconciled: staleReviewsReconciled, items: 0, message: 'No items to review-gate' }, 200, req)
    }

    if (shadowOnly) {
      const shadow = await runPipelineShadow(supabase as unknown as JevPipelineDb, items.map(item => item.id), Deno.env.get('JEV_API_KEY') || Deno.env.get('TYPESAFE_API_KEY') || '', 'validation-2026-10-29')
      return jsonResponse({ success: shadow.errors === 0 && shadow.budget_deferred === 0, source_writes: 0, jev_shadow: shadow }, shadow.errors ? 503 : shadow.budget_deferred ? 429 : 200, req)
    }

    // Evidence checks observe the same candidates without granting approval.
    // Dry runs never spend production funds or write a shadow lease/audit.
    const jevShadow = !dryRun && Deno.env.get('JEV_PIPELINE_SHADOW') !== 'false'
      ? await runPipelineShadow(supabase as unknown as JevPipelineDb, items.map(item => item.id), Deno.env.get('JEV_API_KEY') || Deno.env.get('TYPESAFE_API_KEY') || '')
        .catch(() => ({ mode: 'shadow', evaluated: 0, errors: 1 }))
      : { mode: 'off', evaluated: 0 }

    // Auto-downrank: load source_reliability for the (source, entity) pairs
    // present in this batch. Items from sources with weight < UNRELIABLE_THRESHOLD
    // are forced into review regardless of their combined score.
    const UNRELIABLE_THRESHOLD = 0.40
    const reliabilityKeys = Array.from(new Set(items
      .map(i => `${i.source_name ?? ''}|${i.entity_type ?? ''}`)
      .filter(k => k !== '|')))
    const reliabilityMap = new Map<string, number | null>()
    if (reliabilityKeys.length > 0) {
      const { data: relRows } = await supabase
        .from('source_reliability')
        .select('source_slug, entity_type, weight')
        .in('source_slug', Array.from(new Set(items.map(i => i.source_name).filter(Boolean) as string[])))
      for (const r of relRows ?? []) {
        reliabilityMap.set(`${r.source_slug}|${r.entity_type}`, r.weight)
      }
    }

    // Trust-based auto-approve: community submission items from users with
    // ≥ 5 approved and 0 rejected submissions can bypass review for minor edits.
    const TRUST_MIN_APPROVED = 5
    const trustMap = new Map<string, { approved: number; rejected: number }>()
    const trustOverrides = new Map<string, boolean>()
    const communityItems = items.filter(i => i.source_name === 'community-submissions')
    if (communityItems.length > 0 && !forceReview) {
      // Extract submitter user IDs from enriched_data or raw metadata
      const userIds = new Set<string>()
      for (const ci of communityItems) {
        const enriched = (ci.enriched_data || {}) as Record<string, unknown>
        const uid = (enriched.submitted_by as string) ?? null
        if (uid) userIds.add(uid)
      }
      if (userIds.size > 0) {
        const uidArr = Array.from(userIds)
        const { data: repRows } = await supabase
          .from('user_submission_reputation')
          .select('user_id, approved, rejected')
          .in('user_id', uidArr)
        for (const r of repRows ?? []) {
          trustMap.set(r.user_id, { approved: r.approved, rejected: r.rejected })
        }
        const { data: overrides } = await supabase
          .from('user_trust_overrides')
          .select('user_id, auto_approve')
          .in('user_id', uidArr)
        for (const o of overrides ?? []) {
          trustOverrides.set(o.user_id, o.auto_approve)
        }
        // Steward+ tier grants fast-track regardless of approved-count.
        const { data: tierRows } = await supabase
          .from('user_public_tiers')
          .select('user_id, tier')
          .in('user_id', uidArr)
        for (const t of tierRows ?? []) {
          if (t.tier === 'steward' || t.tier === 'guardian') {
            trustOverrides.set(t.user_id, true)
          }
        }
      }
    }

    // A marketplace row that dedup matched exactly (score >= 0.99) to a live
    // listing is a refresh of that listing (price, stock, source junction). Its
    // ai_confidence_score is the relevance model's opinion of a listing that is
    // already published, so routing it to a human asks nothing about this row.
    // Measured 2026-12-25: 7 such rows (autostraddle, ohmyfantasy) waited at
    // `low_confidence` while 3,215 sibling duplicates had been approved.
    const exactRefresh = new Set<string>()
    const mpIds = items.filter(i => i.target_table === 'marketplace_listings').map(i => i.id)
    if (mpIds.length > 0) {
      const { data: dups } = await supabase
        .from('ingestion_staging')
        .select('id, dedup_match_id, dedup_match_score')
        .in('id', mpIds)
        .eq('dedup_status', 'duplicate')
        .gte('dedup_match_score', 0.99)
        .not('dedup_match_id', 'is', null)
      const matchIds = [...new Set((dups ?? []).map(d => d.dedup_match_id as string))]
      if (matchIds.length > 0) {
        const { data: live } = await supabase
          .from('marketplace_listings').select('id').in('id', matchIds).eq('status', 'active')
        const liveIds = new Set((live ?? []).map(l => l.id as string))
        for (const d of dups ?? []) if (liveIds.has(d.dedup_match_id as string)) exactRefresh.add(d.id as string)
      }
    }

    function isMinorEdit(item: Record<string, unknown>): boolean {
      const enriched = (item.enriched_data || {}) as Record<string, unknown>
      const normalized = (item as Record<string, unknown>).normalized_data as Record<string, unknown> | undefined
      const data = normalized ?? enriched
      if (!data || typeof data !== 'object') return false
      const majorFields = ['name', 'title', 'latitude', 'longitude', 'city_id', 'country_id', 'address']
      for (const f of majorFields) {
        if (f in data) return false
      }
      return Object.keys(data).length <= 3
    }

    let approved = 0
    let sentToReview = 0
    let rejected = 0
    let failed = 0
    let trustAutoApproved = 0

    /** Route an item to human review. Inserts the review_queue row only on the
     * first transition (auto → pending_review); re-gated rows already have one.
     * Stamps enriched_data.review_reason so the admin UI can show WHY. */
    async function sendToReview(
      item: { id: string; review_status: string; target_table: string | null },
      enriched: Record<string, unknown>,
      reason: string,
      details: Record<string, unknown>,
    ): Promise<boolean> {
      if (dryRun) return true
      if (item.review_status !== 'pending_review') {
        const { error: rqErr } = await supabase.from('review_queue').insert({
          entity_type: 'ingestion_staging',
          entity_id:   item.id,
          review_type: reason,
          status:      'pending',
          details: { ...details, target_table: item.target_table, source: 'pipeline-review-gate' },
        })
        if (rqErr) {
          console.error(`review_queue insert ${item.id}: ${rqErr.message}`)
          await supabase.from('ingestion_staging').update({
            error_message: `review_gate: review_queue insert failed: ${rqErr.message}`,
          }).eq('id', item.id)
          return false
        }
      }
      if (item.review_status === 'pending_review' && enriched.review_reason === reason) {
        return true // already routed with the same reason — nothing to write
      }
      const { error: updErr } = await supabase
        .from('ingestion_staging')
        .update({
          review_status: 'pending_review',
          enriched_data: { ...enriched, review_reason: reason },
        })
        .eq('id', item.id)
      if (updErr) {
        console.error(`staging update ${item.id}: ${updErr.message}`)
        return false
      }
      return true
    }

    const directoryIds = items.filter(i => ['venues', 'organizations'].includes(i.target_table ?? '')).map(i => i.id)
    const heldDirectory = new Set<string>()
    if (directoryIds.length) {
      const holds = await supabase.rpc('directory_staging_holds', { ids: directoryIds })
      if (holds.error || !holds.data) return errorResponse('Directory review unavailable', 500, req)
      for (const row of holds.data) heldDirectory.add(row.id)
    }
    const festivalIds=items.filter(i=>i.source_name==='festival-programme').map(i=>i.id)
    const heldGuideRows=new Map<string,string>()
    if(festivalIds.length) {
      const {data:festivalRows,error:festivalError}=await supabase.from('ingestion_staging')
        .select('id,raw_data,normalized_data').in('id',festivalIds)
      if(festivalError || (festivalRows??[]).length!==festivalIds.length)
        return errorResponse('Unable to verify festival programme source membership',500,req)
      for(const row of festivalRows??[]) {
        const norm=(row.normalized_data??{}) as Record<string,unknown>
        if(bearadiseProgrammeHeld(norm,(row.raw_data??{}) as Record<string,unknown>)) {
          const meta=(norm.metadata??{}) as Record<string,unknown>
          const membership=(meta.programme_membership??{}) as Record<string,unknown>
          heldGuideRows.set(row.id,typeof membership.reason==='string'?membership.reason:'Multi-promoter guide requires exact promoter and IBFF edition evidence')
        }
      }
    }
    for (const item of items) {
      const confidence = item.ai_confidence_score || 0
      const enriched = (item.enriched_data || {}) as Record<string, unknown>
      if (heldDirectory.has(item.id)) {
        if (await sendToReview(item, enriched, 'directory_evidence', { requires_manual_review: true })) sentToReview++
        else failed++
        continue
      }
      const qualityScore = enriched.quality_score as number | undefined

      // Graceful fallback: when no completeness score exists (the scorer node
      // didn't run for this row's class), gate on confidence alone instead of
      // silently zeroing the 40% quality weight — that zeroing used to dump
      // entire pipelines (all news) into human review at confidence 1.0.
      const combinedScore = typeof qualityScore === 'number'
        ? (confidence * 0.6) + (qualityScore / 100 * 0.4)
        : confidence

      const relWeight = reliabilityMap.get(`${item.source_name ?? ''}|${item.entity_type ?? ''}`)
      const lowReliability = typeof relWeight === 'number' && relWeight < UNRELIABLE_THRESHOLD

      // A source with a strong track record (weight ≥ 0.8) earns a lower review
      // bar: its reliability substitutes for per-item confidence. Floor at 0.5
      // so no source ever auto-approves genuinely low-confidence rows. The
      // UNRELIABLE floor above and the community-trust path are untouched.
      const effectiveMinConfidence = typeof relWeight === 'number' && relWeight >= 0.8
        ? Math.max(0.5, minConfidence - 0.15)
        : minConfidence

      // Trust-based auto-approve for community submissions (runs before
      // the main score-based gate so trusted submitters can skip review).
      if (item.source_name === 'community-submissions' && !forceReview && !dryRun) {
        const uid = (enriched.submitted_by as string) ?? null
        if (uid) {
          const override = trustOverrides.get(uid)
          const rep = trustMap.get(uid)
          const stewardFastTrack = override === true && (!rep || rep.rejected === 0)
          if ((stewardFastTrack || (override !== false && rep && rep.approved >= TRUST_MIN_APPROVED && rep.rejected === 0)) && isMinorEdit(item as unknown as Record<string, unknown>)) {
            const { error: e } = await supabase
              .from('ingestion_staging')
              .update({
                review_status: 'approved',
                review_notes: stewardFastTrack ? 'Auto-approved: steward trust override' : `Auto-approved: trusted submitter (${rep?.approved ?? 0} approved, 0 rejected)`,
              })
              .eq('id', item.id)
            if (!e) { approved++; trustAutoApproved++; continue }
          }
        }
      }

      // LLM verdict path: pipeline-quality-enhance already judged this row
      // (relevance + quality + publish gate). Consume its verdict instead of
      // re-deriving from completeness — this IS the LLM relevance gate.
      if(heldGuideRows.has(item.id)) {
        const ok=await sendToReview(item,enriched,'festival_programme_membership',{reason:heldGuideRows.get(item.id)})
        if(ok)sentToReview++;else failed++
        continue
      }
      const qualityStatus = enriched.quality_status as string | undefined
      const relevance = enriched.relevance_score as number | undefined
      if (qualityStatus === 'rejected') {
        if (!dryRun) {
          const { error: e } = await supabase
            .from('ingestion_staging')
            .update({
              review_status: 'rejected',
              disposition: 'rejected',
              review_notes: `auto: LLM relevance/quality rejected (relevance ${relevance ?? 'n/a'})`,
            })
            .eq('id', item.id)
          if (e) { failed++; console.error(`reject ${item.id}: ${e.message}`); continue }
        }
        rejected++
        continue
      }
      // Publisher calendars can include unrelated events and stale edition details.
      if (item.source_name === 'festival-programme') {
        const ok = await sendToReview(item, enriched, 'festival_programme_membership', {
          reason: 'Verify festival membership, edition, local time and venue before publication',
        })
        if (ok) sentToReview++
        else failed++
        continue
      }

      if (exactRefresh.has(item.id) && !forceReview) {
        if (!dryRun) {
          const { error: e } = await supabase
            .from('ingestion_staging')
            .update({ review_status: 'approved', review_notes: 'auto: exact duplicate of a live listing (refresh)' })
            .eq('id', item.id)
          if (e) { failed++; console.error(`approve refresh ${item.id}: ${e.message}`); continue }
        }
        approved++
        continue
      }

      // A 'passed' verdict with nothing blocking publishes even when auto_publish
      // was never stamped (older curated-podcast verdicts wrote the status only).
      const blockedList = Array.isArray(enriched.auto_publish_blocked_reasons)
        ? enriched.auto_publish_blocked_reasons as unknown[] : []
      const publishable = enriched.auto_publish === true ||
        (qualityStatus === 'passed' && blockedList.length === 0)
      if (qualityStatus && publishable && !lowReliability && !forceReview) {
        if (!dryRun) {
          const { error: e } = await supabase
            .from('ingestion_staging')
            .update({ review_status: 'approved' })
            .eq('id', item.id)
          if (e) { failed++; console.error(`approve ${item.id}: ${e.message}`); continue }
        }
        approved++
        continue
      }
      if (qualityStatus) {
        // 'review', or 'passed' with the publish gate blocked — a human call.
        const blocked = enriched.auto_publish_blocked_reasons
        const reason = qualityStatus === 'review' ? 'llm_needs_review' : 'auto_publish_blocked'
        const ok = await sendToReview(item, enriched, reason, {
          combined_score: combinedScore, confidence, relevance_score: relevance ?? null,
          blocked_reasons: blocked ?? null,
        })
        if (ok) sentToReview++
        else failed++
        continue
      }
      if (item.target_table === 'news_articles') {
        // No LLM verdict yet (quality-enhance pending/failed for this row).
        // Hold for the verdict rather than confidence-approving past the
        // relevance gate; the sweep re-gates it once the verdict lands.
        const ok = await sendToReview(item, enriched, 'awaiting_llm_verdict', {
          combined_score: combinedScore, confidence,
        })
        if (ok) sentToReview++
        else failed++
        continue
      }

      if (combinedScore >= autoApproveAbove && !lowReliability && !forceReview) {
        if (!dryRun) {
          const { error: e } = await supabase
            .from('ingestion_staging')
            .update({ review_status: 'approved' })
            .eq('id', item.id)
          if (e) { failed++; console.error(`approve ${item.id}: ${e.message}`); continue }
        }
        approved++
      } else if (forceReview || combinedScore < effectiveMinConfidence || lowReliability) {
        const reason = forceReview ? 'force_review'
          : lowReliability ? 'low_source_reliability'
          : 'low_confidence'
        const ok = await sendToReview(item, enriched, reason, {
          combined_score: combinedScore,
          confidence,
          quality_score: qualityScore ?? null,
          source_reliability_weight: relWeight ?? null,
          effective_min_confidence: effectiveMinConfidence,
        })
        if (ok) sentToReview++
        else failed++
      } else {
        if (!dryRun) {
          const { error: e } = await supabase
            .from('ingestion_staging')
            .update({ review_status: 'approved' })
            .eq('id', item.id)
          if (e) { failed++; console.error(`auto-approve ${item.id}: ${e.message}`); continue }
        }
        approved++
      }
    }

    return jsonResponse({
      success: true,
      selection_revision: SELECTION_REVISION,
      stale_reviews_reconciled: staleReviewsReconciled,
      items: approved,
      items_total: items.length,
      items_processed: approved + sentToReview + rejected + failed,
      items_succeeded: approved,
      items_failed: failed,
      approved,
      trust_auto_approved: trustAutoApproved,
      sent_to_review: sentToReview,
      rejected,
      sweep,
      dry_run: dryRun,
      jev_shadow: jevShadow,
    }, 200, req)
  } catch (error) {
    console.error('pipeline-review-gate error:', error)
    return errorResponse((error as Error).message, 500, req)
  }
}))
