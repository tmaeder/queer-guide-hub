import { RSS_EXACT_REVIEW_CANDIDATE } from '../_shared/rss-news-identity.ts'
import { parseIngestionCohort } from '../_shared/ingestion-cohort.ts'
import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import { scoreMarketplaceQuality } from '../_shared/marketplace-pipeline-utils.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import { gateImages } from '../_shared/image-gate.ts'
import { resolveStagingContentType, type ContentType } from '../_shared/content-registry.ts'
import { QUALITY_SCORE_ROW_FILTER, mayAdvanceEnrichmentStatus } from '../_shared/quality-score-gating.ts'
import { personalityQualityDimensions } from '../_shared/personality-quality.ts'
import { scorePlaceQuality } from '../_shared/place-quality.ts'

/** Content types that carry a photo `images[]` array worth gating before commit
 *  (was the IMAGE_GATED_TYPES + IMAGE_GATED_TABLES string sets). */
const IMAGE_GATED_CONTENT_TYPES = new Set<ContentType>(['venue', 'event', 'marketplace', 'news'])

// ============================================================
// Pipeline Quality Score Node
// Computes a 0-100 quality score based on data completeness
// ============================================================

Deno.serve(withErrorReporting('pipeline-quality-score', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const _auth = await requireInternalOrAdmin(req, getServiceClient()); if (_auth instanceof Response) return _auth

  const supabase = getServiceClient()

  try {
    const body = await req.json().catch(() => ({}))
    let cohort: ReturnType<typeof parseIngestionCohort>
    try { cohort = parseIngestionCohort(body) } catch { return errorResponse('invalid_ingestion_cohort', 400, req) }
    const entityType = body.entityType as string
    const minScore = body.minScore ?? 40
    const batchSize = body.batch_size || 50
    const dryRun = body.dry_run || false

    let query = supabase
      .from('ingestion_staging')
      .select('id, normalized_data, enriched_data, entity_type, target_table, enrichment_status, dedup_status, updated_at')
      // Two arms; the arm a row arrives on decides whether the write below may
      // advance enrichment_status. Filter + gate live together in
      // _shared/quality-score-gating.ts so they cannot drift apart — that
      // agreement is the whole correctness property here.
      .or(QUALITY_SCORE_ROW_FILTER)
      .or(`dedup_status.in.(unique,pending),and(${RSS_EXACT_REVIEW_CANDIDATE})`)
      .in('ai_validation_status', ['approved', 'pending'])
      .order('created_at', { ascending: true })
      .limit(batchSize)
    // Optional scoping (mirrors pipeline-validate / pipeline-deduplicate) so a
    // domain-specific drain (e.g. marketplace) doesn't advance other domains' rows.
    if (entityType) query = query.eq('entity_type', entityType)

    if (cohort) query = query.in('id', cohort.ids).eq('target_table', cohort.targetTable).in('disposition', ['pending', 'approved'])

    const { data: items, error } = await query
    if (error) return errorResponse(`Failed to load items: ${error.message}`, 500, req)
    if (!items || items.length === 0) {
      return jsonResponse({ success: true, items: 0, message: 'No items to score' }, 200, req)
    }

    let scored = 0
    for (const item of items) {
      const normalized = (item.normalized_data || {}) as Record<string, unknown>
      const type = item.entity_type || entityType
      // Rubric + gating selection via the content registry (entity_type first,
      // then target_table — the same either-matches shape as the old inline
      // ternary chain). Rubric bodies stay below.
      const cfg = resolveStagingContentType(type, item.target_table)

      // Drop logos / sprites / data-URIs / ad pixels from the image array before
      // scoring + commit. Cheap URL-only checks; dimension/solid-colour checks
      // live downstream in the probe / ingest worker.
      let imageGate: ReturnType<typeof gateImages> | null = null
      if (cfg && IMAGE_GATED_CONTENT_TYPES.has(cfg.type)) {
        const gate = gateImages(normalized.images)
        if (gate.dropped.length > 0) {
          normalized.images = gate.kept
          imageGate = gate
        }
      }

      const rubric = cfg?.qualityRubric ?? 'generic'
      const personalityDimensions = rubric === 'personality'
        ? personalityQualityDimensions({ ...normalized, ...((item.enriched_data ?? {}) as Record<string, unknown>) })
        : null
      const score = rubric === 'personality'
        ? personalityDimensions!.score
        : rubric === 'marketplace'
          ? scoreMarketplaceQuality(normalized)
          : rubric === 'news'
            ? computeNewsScore(normalized)
            : rubric === 'place'
              ? scorePlaceQuality(normalized)
              : computeScore(normalized)

      if (!dryRun) {
        const belowMin = score < minScore
        // Only the 'enriched' arm may advance enrichment_status. A row still at
        // 'pending' must stay claimable by pipeline-enrich-*; see the selector.
        const enrichmentDone = mayAdvanceEnrichmentStatus(item.enrichment_status)
        let write = supabase
          .from('ingestion_staging')
          .update({
            ...(enrichmentDone ? { enrichment_status: 'completed' } : {}),
            enriched_data: {
              ...(item.enriched_data as Record<string, unknown> || {}),
              quality_score: score,
              ...(personalityDimensions
                ? { quality_score_version: 2, quality_dimensions: personalityDimensions }
                : {}),
              ...(imageGate ? { image_gate: { dropped: imageGate.dropped, kept: imageGate.kept.length } } : {}),
            },
            // Persist the filtered image array so the commit RPC (which reads
            // normalized_data->images) never sees the dropped URLs.
            ...(imageGate ? { normalized_data: normalized } : {}),
            ...(belowMin ? { review_status: 'pending_review', disposition: 'pending' } : {}),
          })
          .eq('id', item.id)
        // A matched receipt admitted only for quality must not overwrite a
        // human decision or source change that arrived after the selection.
        if (item.dedup_status === 'duplicate') {
          write = write.eq('updated_at', item.updated_at).in('review_status', ['auto', 'pending_review'])
            .is('reviewed_by', null).is('reviewed_at', null).is('review_notes', null).eq('disposition', 'pending')
          const result = await write.select('id')
          if (result.error || !result.data?.length) continue
        } else {
          await write
        }
      }
      scored++
    }

    return jsonResponse({
      success: true,
      items: scored,
      items_processed: scored,
      items_succeeded: scored,
      dry_run: dryRun,
    }, 200, req)
  } catch (error) {
    console.error('pipeline-quality-score error:', error)
    return errorResponse((error as Error).message, 500, req)
  }
}))

/** News article rubric: title 15, content 30, image 15, author 10, excerpt 10, published_at 5, source 5, tags 10. */
function computeNewsScore(data: Record<string, unknown>): number {
  let score = 0
  const meta = (data.metadata ?? {}) as Record<string, unknown>

  // Title quality (15 pts)
  const title = String(data.name ?? data.title ?? meta.title ?? '')
  if (title.length >= 10) score += 5
  if (title.length >= 30) score += 5
  if (/\s/.test(title) && title.split(/\s+/).length >= 4) score += 5 // multi-word informative title

  // Content depth (30 pts) — the most important signal
  const desc = String(data.description ?? data.content ?? '')
  const stripped = desc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  if (stripped.length > 0) score += 5
  if (stripped.length > 100) score += 5
  if (stripped.length > 300) score += 10
  if (stripped.length > 800) score += 10

  // Image (15 pts)
  const images = data.images as string[] | undefined
  const metaImage = meta.image_url as string | undefined
  if ((images && images.length > 0) || metaImage) score += 15

  // Author (10 pts)
  const author = meta.author as string | undefined
  if (author && author.length > 2) score += 10

  // Excerpt (10 pts)
  const excerpt = meta.excerpt as string | undefined
  if (excerpt && excerpt.length > 20) score += 10

  // Published date (5 pts)
  const pubDate = meta.published_at as string | undefined
  if (pubDate) score += 5

  // Source (5 pts)
  const sourceId = meta.source_id as string | undefined
  if (sourceId) score += 5

  // Tags (10 pts)
  const tags = data.tags as string[] | undefined
  if (tags && tags.length > 0) score += 5
  if (tags && tags.length >= 3) score += 5

  return Math.min(score, 100)
}

function computeScore(data: Record<string, unknown>): number {
  let score = 0
  const max = 100

  // Name (20 pts) — different entity types use different primary name fields.
  // Events use `title`; marketplace uses `title` or `product_name`; venues and
  // personalities use `name`. Without this fallback, events and products were
  // scoring 0 on the name dimension despite being complete.
  const name = String(
    data.name
      ?? data.title
      ?? data.product_name
      ?? (data as Record<string, unknown>).display_name
      ?? '',
  )
  if (name.length > 0) score += 10
  if (name.length > 10) score += 10

  // Description (20 pts)
  const desc = String(data.description || '')
  if (desc.length > 0) score += 10
  if (desc.length > 50) score += 10

  // Location (20 pts)
  const loc = data.location as Record<string, unknown> | undefined
  if (loc) {
    if (loc.lat && loc.lng) score += 10
    if (loc.city || loc.country) score += 10
  }

  // URLs (10 pts)
  const urls = data.urls as string[] | undefined
  if (urls && urls.length > 0) score += 10

  // Images (10 pts)
  const images = data.images as string[] | undefined
  if (images && images.length > 0) score += 10

  // Tags (10 pts)
  const tags = data.tags as string[] | undefined
  if (tags && tags.length > 0) score += 5
  if (tags && tags.length > 3) score += 5

  // Contacts (10 pts)
  const contacts = data.contacts as Record<string, unknown> | undefined
  if (contacts) {
    if (contacts.website) score += 5
    if (contacts.email || contacts.phone) score += 5
  }

  return Math.min(score, max)
}
