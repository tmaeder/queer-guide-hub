import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'

// Stages pending community_submissions (including flyer scan results) into
// ingestion_staging so they flow through the full pipeline.

// Maps community_submissions.content_type (written by workers/submit) to the
// canonical target_table that pipeline-validate / pipeline-commit expect.
// Keep in sync with CONTENT_TYPE_BY_ENTITY in workers/submit/src/supabase.ts.
const TARGET_TABLE: Record<string, string> = {
  venue:       'venues',
  organization: 'organizations',
  event:       'events',
  hotel:       'venues',                // accommodation_type marks it as a hotel downstream
  place:       'venues',                // place is a venue subtype
  product:     'marketplace_listings',
  news:        'news_articles',
  personality: 'personalities',
}
const INGESTIBLE_CONTENT_TYPES = Object.keys(TARGET_TABLE)
// Rows per staging INSERT; see the chunking note at the insert below.
const STAGE_CHUNK = 10

Deno.serve(withErrorReporting('source-community-submissions', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const _auth = await requireInternalOrAdmin(req, getServiceClient()); if (_auth instanceof Response) return _auth
  const supabase = getServiceClient()

  try {
    const body = await req.json().catch(() => ({}))
    const batchLimit  = Math.min(body.batchLimit ?? 100, 500)
    const dryRun      = body.dry_run === true
    const pipelineRunId = body.pipeline_run_id ?? null
    const nodeId        = body.node_id ?? null
    // Social-ingestion config: filter by platform AND require media+safety
    // pre-processing to have completed before staging.
    const platformIn = Array.isArray(body.platform_in) ? body.platform_in.filter((p: unknown) => typeof p === 'string') : null
    const requireRelevance = body.require_relevance_score === true

    let q = supabase
      .from('community_submissions')
      .select('id, content_type, data, submitted_by, flyer_scan_id, platform, sub_source_type, source_url, raw_text, ocr_text, vision_summary, transcript_text, media_urls, media_storage_paths, screenshot_paths, queer_relevance_score, confidence_score, safety_flags, sensitivity_level, permission_level, submitter_metadata, submission_intent, proposed_link_id, proposed_link_table')
      .eq('status', 'pending')
      .order('submitted_at', { ascending: true })
      .limit(batchLimit)

    // Restrict to ingestible entity types in both branches — feedback /
    // pipeline_failure / api_error rows share this table but don't belong in
    // the ingestion pipeline.
    q = q.in('content_type', INGESTIBLE_CONTENT_TYPES).not('data', 'is', null)
    if (platformIn?.length) {
      q = q.in('platform', platformIn)
    }

    if (requireRelevance) {
      q = q.in('media_processing_status', ['done', 'partial', 'skipped', 'not_applicable'])
        .not('queer_relevance_score', 'is', null)
    }

    const { data: rows, error } = await q

    if (error) return errorResponse(error.message, 500, req)
    if (!rows?.length) {
      return jsonResponse({ success: true, skipped: true, reason: 'nothing to stage', items: 0 }, 200, req)
    }

    const stagingRows: Record<string, unknown>[] = []
    const stagedIds: string[] = []

    for (const row of rows) {
      // INGESTIBLE_CONTENT_TYPES filter guarantees a match; defensive fallback
      // just so a future content_type addition doesn't silently misroute.
      const targetTable = TARGET_TABLE[row.content_type ?? ''] ?? 'events'
      // Enrichment: the submitter linked this to an existing entity. Preset the
      // dedup match + force review so the commit_*_staging_batch merge path
      // updates that entity on admin approval (never auto-commits a new record).
      const isEnrich = row.submission_intent === 'enrich' && !!row.proposed_link_id
      // Both branches must set dedup_status/review_status explicitly: PostgREST
      // bulk inserts unify keys across rows, so a batch mixing enrich and
      // non-enrich rows sends explicit NULLs for the missing keys — bypassing
      // the column defaults and violating NOT NULL. The dedup_match_* columns
      // are nullable, so leaving them off the non-enrich branch is fine.
      const enrichFields = isEnrich
        ? {
            dedup_status:     'merge_candidate',
            dedup_match_id:   row.proposed_link_id,
            dedup_match_table: row.proposed_link_table ?? targetTable,
            dedup_match_score: 1.0,
            review_status:    'pending_review',
          }
        : {
            dedup_status:  'pending',
            review_status: 'auto',
          }
      stagingRows.push({
        source_type:     row.platform ? `community-${row.platform}` : 'community-submission',
        target_table:    targetTable,
        ...enrichFields,
        raw_data:        {
          ...((row.data as Record<string, unknown>) ?? {}),
          _submission_id:  row.id,
          _submitted_by:   row.submitted_by,
          _flyer_scan_id:  row.flyer_scan_id ?? null,
          // Media-aware fields propagated to downstream pipeline nodes.
          _platform:                  row.platform ?? null,
          _sub_source_type:           row.sub_source_type ?? null,
          _source_url:                row.source_url ?? null,
          _raw_text:                  row.raw_text ?? null,
          _ocr_text:                  row.ocr_text ?? null,
          _vision_summary:            row.vision_summary ?? null,
          _transcript_text:           row.transcript_text ?? null,
          _media_urls:                row.media_urls ?? null,
          _media_storage_paths:       row.media_storage_paths ?? null,
          _screenshot_paths:          row.screenshot_paths ?? null,
          _queer_relevance_score:     row.queer_relevance_score ?? null,
          _confidence_score:          row.confidence_score ?? null,
          _safety_flags:              row.safety_flags ?? [],
          _sensitivity_level:         row.sensitivity_level ?? null,
          _permission_level:          row.permission_level ?? null,
          _submitter_metadata:        row.submitter_metadata ?? null,
        },
        job_id:          '00000000-0000-0000-0000-000000000000',
        pipeline_run_id: pipelineRunId,
        node_id:         nodeId,
      })
      stagedIds.push(row.id)
    }

    // Insert in small chunks. Every staged row fires the ingestion-domain
    // enqueue trigger, and one flyer scan yields dozens of rows: a single
    // 38-row INSERT hit the 8s statement timeout on 2026-12-10 and, because
    // the whole batch rolled back, three consecutive runs failed, the cron
    // auto-paused, and every submission waited for the 6-hourly events DAG.
    // A chunk that fails now costs only that chunk; the rest still stage and
    // the failed rows stay 'pending' for the next run.
    let succeeded = 0
    const chunkErrors: string[] = []
    if (!dryRun) {
      for (let i = 0; i < stagingRows.length; i += STAGE_CHUNK) {
        const rowsChunk = stagingRows.slice(i, i + STAGE_CHUNK)
        const idsChunk = stagedIds.slice(i, i + STAGE_CHUNK)
        const { error: insErr } = await supabase.from('ingestion_staging').insert(rowsChunk)
        if (insErr && !insErr.message?.includes('duplicate key')) {
          console.error('staging insert failed for chunk:', insErr.message)
          chunkErrors.push(insErr.message)
          continue
        }
        const { error: updErr } = await supabase
          .from('community_submissions')
          .update({ status: 'processing' })
          .in('id', idsChunk)
        if (updErr) console.error('failed to mark processing:', updErr.message)
        succeeded += idsChunk.length
      }
      // Nothing staged at all is a real failure; a partial run is not.
      if (succeeded === 0 && chunkErrors.length > 0) {
        return errorResponse(`staging insert failed: ${chunkErrors[0]}`, 500, req)
      }
    }

    return jsonResponse({
      success: true,
      items: stagingRows.length,
      items_total:     stagingRows.length,
      items_processed: stagingRows.length,
      items_succeeded: dryRun ? 0 : succeeded,
      items_failed:    dryRun ? 0 : stagingRows.length - succeeded,
      ...(chunkErrors.length ? { errors: chunkErrors.slice(0, 3) } : {}),
      dry_run: dryRun,
    }, 200, req)
  } catch (err) {
    console.error('source-community-submissions:', err)
    return errorResponse((err as Error).message, 500, req)
  }
}))
