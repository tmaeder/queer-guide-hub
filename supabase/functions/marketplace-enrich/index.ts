import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin, boundedInt } from '../_shared/supabase-client.ts'
import { logPipelineError } from '../_shared/pipeline-error-log.ts'
import { extractProduct } from '../_shared/marketplace-extract.ts'
import { assertPublicHttpUrl } from '../_shared/ssrf-guard.ts'
import { enrichListings, type Listing } from './enrich.ts'

// ============================================================
// Marketplace Enrich (Phase 1 — Truth Loop, design 2026-06-07)
// Re-fetches a listing's external_url and fills what the first import missed:
// description (JSON-LD Product only) and images. Deterministic, no LLM. Also
// stamps link_health and demotes confirmed-dead links.
//
// Small, resumable batches: rows are taken oldest-checked first, every visit
// stamps link_checked_at, and a run stops at its time or HTML budget
// (enrich.ts). What it did not reach is first in the next run.
// ============================================================

const DEFAULT_BATCH = 10

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const supabase = getServiceClient()
  const auth = await requireInternalOrAdmin(req, supabase)
  if (auth instanceof Response) return auth

  try {
    const body = await req.json().catch(() => ({}))
    const batchSize = boundedInt(body.batch_size ?? body.limit, DEFAULT_BATCH, 60)
    const staleDays = boundedInt(body.stale_days, 7, 365)
    const dryRun = body.dry_run === true
    const staleThreshold = new Date(Date.now() - staleDays * 86_400_000).toISOString()

    const { data: listings, error: fetchErr } = await supabase.rpc('marketplace_due_for_enrichment', {
      p_stale_before: staleThreshold,
      p_limit: batchSize,
    })

    if (fetchErr) return errorResponse(`load: ${fetchErr.message}`, 500, req)
    if (!listings || listings.length === 0) {
      return jsonResponse({ success: true, items: 0, message: 'nothing to enrich' }, 200, req)
    }

    const report = await enrichListings(listings as Listing[], {
      dryRun,
      extract: extractProduct,
      fetcher: (input, init) => {
        assertPublicHttpUrl(String(input))
        return fetch(input, init)
      },
      write: async (id, update) => {
        const { error } = await supabase.from('marketplace_listings').update(update).eq('id', id)
        return error ? error.message : null
      },
    })

    // Nothing was stored: that is a failed run, whatever the pages said.
    const failed = report.write_failed > 0 && report.write_failed === report.items_processed
    return jsonResponse({ success: !failed, items: report.items_processed, dry_run: dryRun, ...report }, failed ? 500 : 200, req)
  } catch (error) {
    console.error('marketplace-enrich:', error)
    await logPipelineError(supabase, 'marketplace-enrich', error, { severity: 'error' })
    return errorResponse((error as Error).message, 500, req)
  }
})
