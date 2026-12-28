// marketplace-tag-backfill — per-product re-categorisation + attribute mining (P1b).
// Evidence ladder, run per product in trust order (design §2, revised 2026-06-10):
//   tier 1  merchant truth (free)  classifyMerchantType() over the merchant's own
//                                  product_type/category label from
//                                  marketplace_listing_sources.raw. A label naming a
//                                  milder category is proposed for review, as a CATEGORY.
//   tier 2  text extract (free)    classifyDepartment() over title/desc where tier 1 has
//                                  no signal. Never proposes a lower content rating.
//                                  Attribute mining (material/occasion/vibe) + per-item
//                                  relevance re-score run for every product.
//   tier 3  llm (gated)            extractMarketplaceTagsFromText, circuit-broken,
//                                  daily-capped, vocab-constrained. Attributes auto-apply
//                                  >=0.8. Never proposes a lower content rating.
//
// Category and content rating are corrected separately: a changed subcategory alone never
// lowers content_rating (DB trigger), and staff set the level in content_rating_override.
//
// Writing `subcategory` recomputes the generated subcategory_slug + content_rating +
// department columns. One UPDATE per product fires the search trigger — the batch cap
// (default 150) protects the disk-constrained search sync.
//
// Auth: X-Webhook-Secret (cron) or admin/service-role. Idempotent.
// Body: { sources?: ('extract'|'llm')[], batch_limit?, daily_cap?, dry_run?, listing_ids? }

import { getCorsHeaders, getServiceClient, requireInternalOrAdmin, jsonResponse } from '../_shared/supabase-client.ts'
import { hasValidWebhookSecret } from '../_shared/webhook-auth.ts'
import { withCircuitBreaker, CircuitOpenError } from '../_shared/circuit-breaker.ts'
import {
  classifyMerchantType,
  loadAttributeTags,
  normalizeMarketplaceProduct,
  subcategoryAction,
  ratingRank,
  departmentSupportsRating,
  attributeSlug,
  type AttributeKind,
} from '../_shared/marketplace-normalize.ts'
import { extractMarketplaceTagsFromText } from '../_shared/ai-enrichment.ts'
import { loadReviewQueueGuard } from '../_shared/review-queue-guard.ts'

const STEP = 'marketplace-tag-backfill'
const AUTO_APPLY_CONFIDENCE = 0.8
const TIER2_APPLY_CONFIDENCE = 0.7

// The only field this function review-gates, and the only one this queue has ever held.
// Named rather than inlined so the pre-select, the insert and the skip key cannot drift
// apart — the unscoped delete this replaced is what that drift looks like.
const GATED_FIELD = 'subcategory'
const FLOOR_FIELD = 'content_rating_floor'
const RATINGS = ['sfw', 'suggestive', 'adult', 'explicit'] as const

const DEPARTMENT_SLUGS = [
  'sex_toys', 'anal_toys', 'cock_rings_and_stretchers', 'pumps_and_enlargement', 'chastity',
  'bdsm_and_bondage', 'pup_and_pet_play', 'fetish_wear', 'underwear_and_swimwear', 'swimwear',
  'hygiene_and_care', 'jewelry_and_pins', 'books_and_art', 'apparel_and_accessories',
]
// display strings for slugs the LLM proposes (subset of normalizer DEPARTMENTS)
const DISPLAY: Record<string, string> = {
  sex_toys: 'Sex Toys', anal_toys: 'Anal Toys', cock_rings_and_stretchers: 'Cock Rings and Stretchers',
  pumps_and_enlargement: 'Pumps and Enlargement', chastity: 'Chastity', bdsm_and_bondage: 'BDSM and Bondage',
  pup_and_pet_play: 'Pup and Pet Play', fetish_wear: 'Fetish Wear', underwear_and_swimwear: 'Underwear and Swimwear',
  swimwear: 'Swimwear', hygiene_and_care: 'Hygiene and Care', jewelry_and_pins: 'Jewelry and Pins',
  books_and_art: 'Books and Art', apparel_and_accessories: 'Apparel and Accessories',
}

interface ListingRow {
  id: string
  title: string
  description: string | null
  brand: string | null
  subcategory: string | null
  subcategory_slug: string | null
  content_rating: string | null
  community_owned_tags: string[] | null
  lgbti_relevance_score: number | null
  has_attributes: boolean
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: getCorsHeaders(req) })

  const supabase = getServiceClient()
  if (!hasValidWebhookSecret(req, 'MARKETPLACE_TAG_WEBHOOK_SECRET')) {
    const auth = await requireInternalOrAdmin(req, supabase)
    if (auth instanceof Response) return auth
  }

  const body = await req.json().catch(() => ({}))
  const sources: string[] = Array.isArray(body.sources) && body.sources.length ? body.sources : ['extract']
  const wantLlm = sources.includes('llm')
  const batchLimit: number = body.batch_limit ?? (wantLlm ? 40 : 150)
  const dailyCap: number = body.daily_cap ?? (wantLlm ? 80 : 600)
  const dryRun: boolean = body.dry_run ?? false
  const listingIds: string[] | undefined = body.listing_ids

  // Daily cap (skipped for explicit listing_ids).
  const since = new Date(); since.setUTCHours(0, 0, 0, 0)
  const { count: doneToday } = await supabase
    .from('enrichment_log').select('id', { count: 'exact', head: true })
    .eq('step', STEP).eq('status', 'done').gte('created_at', since.toISOString())
  if (!listingIds?.length && (doneToday ?? 0) >= dailyCap) {
    return jsonResponse({ processed: 0, capped: true, done_today: doneToday, daily_cap: dailyCap }, 200, req)
  }
  const remaining = listingIds?.length ? batchLimit : Math.min(batchLimit, dailyCap - (doneToday ?? 0))

  // Work-list.
  let listings: ListingRow[]
  if (listingIds?.length) {
    const { data, error } = await supabase
      .from('marketplace_listings')
      .select('id, title, description, brand, subcategory, subcategory_slug, content_rating, community_owned_tags, lgbti_relevance_score')
      .in('id', listingIds)
    if (error) return jsonResponse({ error: error.message, success: false }, 500, req)
    listings = (data ?? []).map((r) => ({ ...r, has_attributes: false })) as ListingRow[]
  } else {
    const { data, error } = await supabase.rpc('marketplace_due_for_tagging', { p_limit: remaining })
    if (error) return jsonResponse({ error: error.message, success: false }, 500, req)
    listings = (data ?? []) as ListingRow[]
  }
  if (!listings.length) return jsonResponse({ processed: 0, message: 'no listings due' }, 200, req)

  // Controlled vocab (bare slugs) + slug -> assignable tag id. Merged attribute tags
  // resolve to their live merge target (occ-pride -> news-pride) instead of dropping out.
  let vocab, tagIdBySlug: Map<string, string>
  try {
    ({ vocab, tagIdBySlug } = await loadAttributeTags(supabase))
  } catch (e) {
    console.error('loadAttributeTags failed:', e)
    return jsonResponse({ error: 'vocab_load_failed', success: false }, 500, req)
  }

  // Tier-1 evidence: merchant type labels per listing (one batched query).
  const ids = listings.map((l) => l.id)
  const { data: srcRows } = await supabase
    .from('marketplace_listing_sources')
    .select('listing_id, raw')
    .in('listing_id', ids)
  // Only raw->product_type is per-product merchant truth. raw->category is source-level
  // boilerplate (misterb/forttroff: all 'fetish_gear'; supergayunderwear: all 'underwear')
  // and must NOT be trusted as tier 1 — those listings fall through to text extraction.
  const merchantTypeByListing = new Map<string, string>()
  for (const s of srcRows ?? []) {
    const raw = (s.raw ?? {}) as Record<string, unknown>
    const label = String(raw.product_type ?? '').trim()
    if (label && !merchantTypeByListing.has(s.listing_id)) merchantTypeByListing.set(s.listing_id, label)
  }
  // Department (v4 taxonomy / human review) decides whether a rating raise may apply
  // directly or must be reviewed.
  const { data: deptRows } = await supabase.from('marketplace_listings').select('id, department').in('id', ids)
  const departmentById = new Map<string, string | null>((deptRows ?? []).map((r) => [r.id, r.department]))

  let retyped = 0, attrsAdded = 0, gated = 0, relevanceUpdated = 0
  let queued = 0, queueSkipped = 0, queueRejected = 0, queueErrors = 0, ratingLookupFailed = 0
  const results: Array<Record<string, unknown>> = []

  // Listings already awaiting a decision on this field, read ONCE per run.
  //
  // This replaces a delete-then-insert whose delete was ALSO unscoped — it matched on
  // (listing_id, status='open') with no `.eq('field', …)`, so it removed every open row
  // for the listing whatever field it belonged to. That is latent rather than active
  // (measured: `subcategory` is the only field this queue has ever held, 1,431 of 1,431
  // rows) but it is a defect waiting for the first writer that queues a second field.
  //
  // A failed read must not be indistinguishable from "nothing is queued" — that is the
  // same defect one layer down — so the set stays NULL rather than becoming an empty Set
  // and uq_erq_open decides instead.
  const guard = await loadReviewQueueGuard(supabase, {
    view: 'marketplace_review_queue',
    idColumn: 'listing_id',
    fields: [GATED_FIELD, FLOOR_FIELD],
    ids: listings.map((l) => l.id),
  })

  // queue_* keys are omitted when zero so their presence carries meaning. This function
  // writes no admin_automation_runs row of its own — the cron posts through
  // automation_http_post, which files the RESPONSE BODY against the run — so the response
  // is the only place these counters can surface.
  const queueSummary = () => ({
    ...(queued ? { queued } : {}),
    ...(queueSkipped ? { queue_skipped: queueSkipped } : {}),
    ...(queueRejected ? { queue_rejected_before: queueRejected } : {}),
    ...(queueErrors ? { queue_errors: queueErrors } : {}),
    ...(guard.precheckFailed ? { queue_precheck_failed: true } : {}),
  })

  for (const l of listings) {
    const started = Date.now()
    let status: string
    try {
      const currentSlug = l.subcategory_slug ?? ''
      // Both sides of the rating comparison come from marketplace_content_rating(), the
      // function that generates the column: contentTierRank() is a narrower TS mirror and
      // saw "rises" the real rating did not make. A failed lookup returns null -> no write.
      const currentRank = ratingRank(l.content_rating)
      const sqlRank = async (subcategory: string): Promise<number | null> => {
        const { data, error } = await supabase.rpc('marketplace_content_rating', {
          p_subcategory: subcategory, p_title: l.title, p_description: l.description,
        })
        if (error || typeof data !== 'string') { ratingLookupFailed++; return null }
        return ratingRank(data)
      }
      const hasLabel = !!(l.subcategory ?? '').trim()

      // --- Tier 1: merchant truth ---
      const merchantLabel = merchantTypeByListing.get(l.id) ?? null
      const tier1 = classifyMerchantType(merchantLabel)

      // --- Tier 2: text extract (department fallback + attributes + relevance) ---
      const ex = normalizeMarketplaceProduct(
        { title: l.title, description: l.description, brand: l.brand, subcategory: l.subcategory, communityOwnedTags: l.community_owned_tags },
        vocab,
      )

      // Department decision.
      let nextSubcategory: string | null = null
      let raiseTo = 0 // rank the proposal raises the rating to
      let deptSource = 'none'
      const gatedProposals: Array<{ field?: string; value: Record<string, unknown>; cite: unknown[]; confidence: number; model: string }> = []
      // Rating RAISES the product's department does not support. Kept apart from the
      // category proposals above: those may never carry a rating change.
      const floorProposals: typeof gatedProposals = []
      const candidate = tier1 ?? (ex.departmentConfidence >= TIER2_APPLY_CONFIDENCE
        ? { slug: ex.departmentSlug, display: ex.department, confidence: ex.departmentConfidence }
        : null)
      if (candidate && candidate.slug !== currentSlug) {
        const candidateRank = await sqlRank(candidate.display)
        const action = candidateRank === null ? 'skip' : subcategoryAction(currentRank, candidateRank, hasLabel, !!tier1)
        if (action === 'gate') {
          // Merchant evidence only (see subcategoryAction). Approving it changes the
          // category; the database keeps the content rating.
          gatedProposals.push({
            value: { subcategory: candidate.display, keeps_rating: l.content_rating, rationale: 'merchant product type names another category; the content rating stays' },
            cite: [], confidence: candidate.confidence, model: 'merchant',
          })
        } else if (action === 'apply') {
          nextSubcategory = candidate.display
          raiseTo = candidateRank ?? 0
          deptSource = tier1 ? 'merchant' : 'extract'
        }
      }

      // Attributes (always; bare slug -> namespaced unified_tags id).
      const assignments: string[] = []
      for (const kind of ['material', 'occasion', 'vibe'] as AttributeKind[]) {
        for (const bare of ex.attributes[kind]) {
          const id = tagIdBySlug.get(attributeSlug(kind, bare))
          if (id) assignments.push(id)
        }
      }

      // --- Tier 3: LLM gap-fill (only where the free tiers left it thin) ---
      let llmConfidence: number | null = null
      const thinDept = !tier1 && ex.departmentConfidence < TIER2_APPLY_CONFIDENCE
      const thinAttrs = assignments.length === 0 && (l.description ?? '').trim().length >= 80
      if (wantLlm && (thinDept || thinAttrs)) {
        let ai
        try {
          ai = await withCircuitBreaker(supabase, 'llm.marketplace-tag', () =>
            extractMarketplaceTagsFromText(supabase, {
              title: l.title, description: l.description, brand: l.brand,
              allowedDepartments: DEPARTMENT_SLUGS,
              allowedMaterial: [...vocab.material], allowedOccasion: [...vocab.occasion], allowedVibe: [...vocab.vibe],
            }))
        } catch (e) {
          if (e instanceof CircuitOpenError) {
            return jsonResponse({ processed: results.length, retyped, attrs_added: attrsAdded, gated, ...queueSummary(), circuit_open: true, results }, 200, req)
          }
          throw e
        }
        if (ai) {
          llmConfidence = ai.confidence ?? 0.5
          if ((ai.confidence ?? 0) >= AUTO_APPLY_CONFIDENCE) {
            for (const kind of ['material', 'occasion', 'vibe'] as AttributeKind[]) {
              for (const bare of (ai[kind] ?? [])) {
                const id = tagIdBySlug.get(attributeSlug(kind, bare))
                if (id && !assignments.includes(id)) assignments.push(id)
              }
            }
          }
          if (thinDept && !nextSubcategory && ai.department && ai.department !== currentSlug) {
            const aiRank = await sqlRank(DISPLAY[ai.department])
            const aiAction = aiRank === null ? 'skip' : subcategoryAction(currentRank, aiRank, hasLabel)
            if (aiAction === 'apply' && (ai.confidence ?? 0) >= AUTO_APPLY_CONFIDENCE) {
              nextSubcategory = DISPLAY[ai.department]
              raiseTo = aiRank ?? 0
              deptSource = 'llm'
            }
          }
        }
      }

      // Per-item relevance (replaces flat per-source defaults).
      const newRelevance = ex.relevance
      const relevanceChanged = Math.abs((l.lgbti_relevance_score ?? 0) - newRelevance) >= 0.05

      if (!dryRun) {
        // tagged_at is the tag engine's own resume marker — classified_at belongs to
        // classify-relevance-backfill (it selects WHERE classified_at IS NULL).
        const update: Record<string, unknown> = { tagged_at: new Date().toISOString() }
        // A product with a merchant label keeps it: the label is evidence for the v4
        // taxonomy. The rise goes into content_rating_floor instead. Only an empty
        // label is filled with the department.
        if (nextSubcategory) {
          const floor = RATINGS[raiseTo - 1]
          const department = departmentById.get(l.id) ?? null
          if (hasLabel && departmentSupportsRating(department, floor)) update.content_rating_floor = floor
          else if (hasLabel) {
            // The department does not support this raise: a person decides.
            floorProposals.push({
              field: FLOOR_FIELD,
              value: { content_rating_floor: floor, current_rating: l.content_rating, department },
              cite: [], confidence: 0.5, model: deptSource,
            })
          } else update.subcategory = nextSubcategory
        }
        if (relevanceChanged) update.lgbti_relevance_score = newRelevance
        // An ignored error here reported the product as tagged while nothing was written.
        const { error: uErr } = await supabase.from('marketplace_listings').update(update).eq('id', l.id)
        if (uErr) throw new Error(`listing update: ${uErr.message}`)

        if (assignments.length) {
          const { error: aErr } = await supabase.from('unified_tag_assignments').upsert(
            assignments.map((tag_id) => ({ tag_id, entity_id: l.id, entity_type: 'marketplace_listing' })),
            { onConflict: 'tag_id,entity_id,entity_type', ignoreDuplicates: true },
          )
          if (!aErr) attrsAdded += assignments.length
        }

        // Queue category proposals, skip-if-open. Nothing here deletes: a proposal
        // leaves this queue only by being approved or rejected.
        //
        // If our evidence changed while a row is open, the OPEN row wins until someone
        // acts on it.
        for (const g of [...gatedProposals, ...floorProposals]) {
          // `rejected` is the treadmill stop: this exact proposal was already refused,
          // and nothing about the listing changed, so re-offering it just burns another
          // review cycle. A CHANGED proposal is not suppressed.
          const field = g.field ?? GATED_FIELD
          const block = guard.blocked(l.id, field, g.value)
          if (block === 'open') { queueSkipped++; continue }
          if (block === 'rejected') { queueRejected++; continue }
          const { error: insErr } = await supabase.from('marketplace_review_queue').insert({
            listing_id: l.id, field, proposed_value: g.value,
            citations: g.cite, confidence: g.confidence, model: g.model, status: 'open',
          })
          if (!insErr) {
            queued++
            // Tiers 1/2 and tier 3 are mutually exclusive by construction (`thinDept`
            // requires the tier-1/2 candidate to be null), so this array holds at most one
            // entry today. Recording the insert anyway means a future second proposal
            // cannot double-insert instead of being recognised as a duplicate.
            guard.markQueued(l.id, field)
          } else if (insErr.code === '23505') {
            // uq_erq_open refused a second open row: the database enforcing the invariant
            // the pre-select could not see. Same outcome as a skip, not a fault.
            queueSkipped++
          } else {
            // Previously `.then(() => {}, () => {})` swallowed this, so a duplicate, a
            // genuine write failure and a success were the same silence.
            queueErrors++
            console.warn(`marketplace_review_queue insert ${l.id}: ${insErr.message}`)
          }
        }
      } else if (assignments.length) {
        attrsAdded += assignments.length
      }

      status = 'done'
      if (nextSubcategory) retyped++
      if (gatedProposals.length) gated++
      if (relevanceChanged) relevanceUpdated++
      results.push({
        id: l.id, title: l.title.slice(0, 60), merchant_label: merchantLabel,
        dept: nextSubcategory ? (hasLabel ? `(kept, rating floor ${RATINGS[raiseTo - 1]})` : nextSubcategory) : '(kept)', dept_source: deptSource,
        attrs: assignments.length, gated: gatedProposals.length > 0, llm_confidence: llmConfidence,
      })
    } catch (e) {
      status = 'failed'
      results.push({ id: l.id, status: 'error', error: e instanceof Error ? e.message : String(e) })
    }
    if (!dryRun) {
      await supabase.from('enrichment_log').insert({
        entity_type: 'marketplace_listing', entity_id: l.id, step: STEP, status, duration_ms: Date.now() - started,
      }).then(() => {}, () => {})
    }
  }

  return jsonResponse({
    processed: listings.length, retyped, attrs_added: attrsAdded, gated,
    relevance_updated: relevanceUpdated, ...queueSummary(),
    ...(ratingLookupFailed ? { rating_lookup_failed: ratingLookupFailed } : {}), dry_run: dryRun, sources, results,
  }, 200, req)
})
