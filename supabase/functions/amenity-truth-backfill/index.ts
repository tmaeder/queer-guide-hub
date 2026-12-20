// amenity-truth-backfill — fills + cleans venue amenities & accessibility.
// Three sources, run per venue in cost order:
//   extract  (free)    re-classify existing amenities+tags+desc into clean canonical
//                      buckets via _shared/amenity-normalize. Auto-applies.
//   places   (key-gated) Google Places Details v1 booleans -> slugs. Auto-applies
//                      (structured provider data, not inference). Selector targets the
//                      744 venues carrying platform_ids.google; silent no-op until the
//                      GOOGLE_PLACES_API_KEY secret is provisioned. Field mask stays in
//                      the free monthly tier at the default daily cap.
//   llm      (gated)   extract amenities from description, constrained to the vocab.
//                      Amenities auto-apply at >=0.8; ACCESSIBILITY is ALWAYS review-gated.
//
// Default sources = ['extract'] so the routine cron is cheap and never burns LLM.
// Operators pass sources:['extract','llm'] (smaller batch/cap) for LLM enrichment runs.
//
// Auth: X-Webhook-Secret (cron) or admin/service-role. No-op safe; idempotent.
// Body: { batch_limit?, daily_cap?, dry_run?, venue_ids?, sources? }

import { getCorsHeaders, getServiceClient, requireInternalOrAdmin, jsonResponse } from '../_shared/supabase-client.ts'
import { hasValidWebhookSecret } from '../_shared/webhook-auth.ts'
import { withCircuitBreaker, CircuitOpenError } from '../_shared/circuit-breaker.ts'
import { detectVenueDescriptionAmenities, loadAmenityVocabulary, normalizeVenueAmenities, type AmenityVocab } from '../_shared/amenity-normalize.ts'
import { extractVenueAmenitiesFromText } from '../_shared/ai-enrichment.ts'
import { loadReviewQueueGuard } from '../_shared/review-queue-guard.ts'

const STEP = 'amenity-truth-backfill'                  // enrichment_log step (hyphen)
const AUTOMATION_SLUG = 'amenity_truth_backfill'        // admin_automations slug (underscore)
const AUTO_APPLY_CONFIDENCE = 0.8

// The fields this function ever review-gates. Used to scope the open-queue pre-select
// below; other writers queue other fields on the same venues and are none of our
// business. A field added to the gated set but not to this list degrades safely — the
// pre-select misses it, the insert is refused by uq_erq_open, and the existing open row
// survives — but it is then counted as a skip rather than recognised as one.
const GATED_FIELDS = ['accessibility_attributes', 'accessibility_notes'] as const

type Source = 'extract' | 'places' | 'llm'

// Google Places v1 boolean field -> { kind, slug }. The wheelchair booleans live
// inside `accessibilityOptions`; the rest are top-level place fields. Every slug is
// verified present in public.amenities — a value outside the vocabulary must never
// be written. (`restroom` used to map to 'food-service'; that pairing was wrong and
// the field carries no amenity we track, so it is deliberately absent.)
const PLACES_BOOLEAN_MAP: Record<string, { kind: 'amenity' | 'accessibility'; slug: string }> = {
  'accessibilityOptions.wheelchairAccessibleEntrance': { kind: 'accessibility', slug: 'wheelchair-accessible' },
  'accessibilityOptions.wheelchairAccessibleRestroom': { kind: 'accessibility', slug: 'accessible-restroom' },
  'accessibilityOptions.wheelchairAccessibleParking': { kind: 'accessibility', slug: 'accessible-parking' },
  'outdoorSeating': { kind: 'amenity', slug: 'outdoor-seating' },
  'liveMusic': { kind: 'amenity', slug: 'live-music' },
  'servesBeer': { kind: 'amenity', slug: 'beer' },
  'servesCocktails': { kind: 'amenity', slug: 'cocktails' },
  'servesCoffee': { kind: 'amenity', slug: 'coffee' },
  'servesBreakfast': { kind: 'amenity', slug: 'breakfast' },
  'allowsDogs': { kind: 'amenity', slug: 'pets-allowed' },
}

const PLACES_FIELD_MASK = [
  'accessibilityOptions',
  ...Object.keys(PLACES_BOOLEAN_MAP).filter((k) => !k.startsWith('accessibilityOptions.')),
].join(',')

function uniqSorted(...arrs: (string[] | null | undefined)[]): string[] {
  const s = new Set<string>()
  for (const a of arrs) for (const x of a ?? []) if (x) s.add(x)
  return [...s].sort()
}

interface VenueRow {
  id: string
  name: string
  category: string | null
  description: string | null
  tags: string[] | null
  amenities: string[] | null
  accessibility_attributes: string[] | null
  platform_ids: Record<string, unknown> | null
}

/** Google Places Details (v1) — Phase 7. No-op without GOOGLE_PLACES_API_KEY or a
 *  place id, so the routine cron stays free until the key is provisioned. Only
 *  booleans that are literally `true` map to slugs; absent/false/unknown write
 *  nothing (absence of data, never a negative claim). */
async function fetchPlacesFeatures(
  _supabase: ReturnType<typeof getServiceClient>,
  placeId: string | null,
): Promise<{ amenities: string[]; accessibility: string[] }> {
  const empty = { amenities: [], accessibility: [] }
  const apiKey = Deno.env.get('GOOGLE_PLACES_API_KEY')
  if (!placeId || !apiKey) return empty

  let body: Record<string, unknown>
  try {
    const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
      headers: { 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': PLACES_FIELD_MASK },
    })
    // 404 = stale/merged place id; anything else non-OK is transport/quota. Both
    // yield empty rather than throwing — one bad id must not kill the batch.
    if (!res.ok) {
      console.warn(`places details ${placeId}: HTTP ${res.status}`)
      return empty
    }
    body = await res.json()
  } catch (e) {
    console.warn(`places details ${placeId}: ${e instanceof Error ? e.message : e}`)
    return empty
  }

  const amenities: string[] = []
  const accessibility: string[] = []
  for (const [path, m] of Object.entries(PLACES_BOOLEAN_MAP)) {
    const value = path.split('.').reduce<unknown>(
      (acc, key) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[key] : undefined),
      body,
    )
    if (value === true) (m.kind === 'accessibility' ? accessibility : amenities).push(m.slug)
  }
  return { amenities: amenities.sort(), accessibility: accessibility.sort() }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: getCorsHeaders(req) })

  const supabase = getServiceClient()
  if (!hasValidWebhookSecret(req, 'AMENITY_QUALITY_WEBHOOK_SECRET')) {
    const auth = await requireInternalOrAdmin(req, supabase)
    if (auth instanceof Response) return auth
  }

  const body = await req.json().catch(() => ({}))
  const sources: Source[] = Array.isArray(body.sources) && body.sources.length ? body.sources : ['extract']
  const wantLlm = sources.includes('llm')
  const wantPlaces = sources.includes('places')
  const batchLimit: number = body.batch_limit ?? (wantLlm ? 5 : 25)
  const dailyCap: number = body.daily_cap ?? (wantLlm ? 80 : 600)
  const dryRun: boolean = body.dry_run ?? false
  const onlyFillable: boolean = body.only_fillable ?? false
  const venueIds: string[] | undefined = body.venue_ids
  const runStarted = new Date()

  // Daily cap (skipped for explicit venue_ids).
  const since = new Date(); since.setUTCHours(0, 0, 0, 0)
  const { count: doneToday } = await supabase
    .from('enrichment_log').select('id', { count: 'exact', head: true })
    .eq('step', STEP).eq('status', 'done').gte('created_at', since.toISOString())
  if (!venueIds?.length && (doneToday ?? 0) >= dailyCap) {
    return jsonResponse({ processed: 0, capped: true, done_today: doneToday, daily_cap: dailyCap }, 200, req)
  }
  const remaining = venueIds?.length ? batchLimit : Math.min(batchLimit, dailyCap - (doneToday ?? 0))

  // Work-list.
  let venues: VenueRow[]
  if (venueIds?.length) {
    const { data, error } = await supabase
      .from('venues')
      .select('id, name, category, description, tags, amenities, accessibility_attributes, platform_ids')
      .in('id', venueIds)
    if (error) return jsonResponse({ error: error.message, success: false }, 500, req)
    venues = (data ?? []) as VenueRow[]
  } else if (wantPlaces) {
    // Places runs only make sense for venues that CARRY a place id (744 backfilled
    // from the patroc import, 20260822055141) — the generic selector ranks by
    // amenity emptiness and would feed this run venues the source cannot see.
    // amenities_verified marks a completed Places pass, so re-runs drain the rest.
    const { data, error } = await supabase
      .from('venues')
      .select('id, name, category, description, tags, amenities, accessibility_attributes, platform_ids')
      .is('duplicate_of_id', null)
      .not('platform_ids->google', 'is', null)
      .not('amenities_verified', 'is', true)
      .order('id')
      .limit(remaining)
    if (error) return jsonResponse({ error: error.message, success: false }, 500, req)
    venues = (data ?? []) as VenueRow[]
  } else {
    const { data, error } = await supabase.rpc('venues_due_for_amenity_backfill', { p_limit: remaining, p_only_fillable: onlyFillable })
    if (error) return jsonResponse({ error: error.message, success: false }, 500, req)
    venues = (data ?? []) as VenueRow[]
  }
  if (!venues.length) {
    if (!venueIds?.length) await recordRun(supabase, runStarted, { processed: 0, message: 'no venues due', sources, only_fillable: onlyFillable })
    return jsonResponse({ processed: 0, message: 'no venues due' }, 200, req)
  }

  const vocab: AmenityVocab = await loadAmenityVocabulary(supabase, true)
  const amenitySlugs = [...vocab.amenity]
  const accessibilitySlugs = [...vocab.accessibility]

  let cleaned = 0, filled = 0, gated = 0, queued = 0, queueSkipped = 0, queueRejected = 0, queueErrors = 0
  // Accessibility slugs the evidence guard dropped, by reason. Reported because
  // a refusal nobody counts reads exactly like a model that proposed nothing.
  const evidenceRefused: Record<string, number> = {}
  // Only the two reasons a human can act on: `unrecognised_slug` names a gap in
  // the evidence vocabulary, `miscited` names a claim the source DOES support
  // that was cited to the wrong sentence and is worth re-deriving.
  const refusedDetail: string[] = []
  const results: Array<Record<string, unknown>> = []

  // Fields already awaiting a human. `uq_erq_open` is a PARTIAL unique index on
  // (entity_type, entity_id, field) WHERE status='open', which ON CONFLICT inference
  // cannot target from PostgREST — so idempotency is enforced here instead, which also
  // saves re-proposing a venue someone is already reviewing. Rejected and approved rows
  // are not 'open', so they are never re-suggested.
  //
  // This replaces a delete-then-insert: the old shape destroyed the open row and wrote a
  // fresh one on every visit, so the exact text a reviewer was reading vanished with no
  // tombstone in the queue and no copy anywhere else — a gated proposal gets NO
  // `venue_field_provenance` row, so the queue row is its only copy.
  //
  // One query per run, not per venue. Read even on a dry run, so a dry run reports the
  // same queued/skipped split a real run would produce.
  const guard = await loadReviewQueueGuard(supabase, {
    view: 'venue_review_queue',
    idColumn: 'venue_id',
    fields: GATED_FIELDS,
    ids: wantLlm ? venues.map((v) => v.id) : [],
  })

  for (const v of venues) {
    const started = Date.now()
    let status: string
    try {
      // --- Source 1: extract (free, auto-apply) ---
      const ex = normalizeVenueAmenities(
        { amenities: v.amenities, tags: v.tags, description: v.description, category: v.category },
        vocab,
      )
      const describedAmenities = detectVenueDescriptionAmenities(v.description, v.category, vocab)
      let nextAmenities = uniqSorted(ex.amenities, describedAmenities)
      let nextAccessibility = uniqSorted(v.accessibility_attributes, ex.accessibility)
      const nextTags = uniqSorted(v.tags, ex.queerTags)
      let verified = false
      const provenance: Array<{ field: string; source: string; value: string[]; confidence: number }> = [
        { field: 'amenities', source: 'existing', value: ex.amenities, confidence: 0.95 },
        { field: 'amenities', source: 'description', value: describedAmenities, confidence: 0.9 },
      ]

      // --- Source 2: places (deferred, auto-apply) ---
      if (wantPlaces) {
        const placeId = (v.platform_ids?.google as string | undefined) ?? null
        const pf = await fetchPlacesFeatures(supabase, placeId)
        if (pf.amenities.length || pf.accessibility.length) {
          nextAmenities = uniqSorted(nextAmenities, pf.amenities)
          nextAccessibility = uniqSorted(nextAccessibility, pf.accessibility)
          verified = true
          provenance.push({ field: 'amenities', source: 'google', value: pf.amenities, confidence: 0.9 })
          if (pf.accessibility.length) provenance.push({ field: 'accessibility_attributes', source: 'google', value: pf.accessibility, confidence: 0.9 })
        }
      }

      // --- Source 3: llm (amenities auto >=0.8; accessibility ALWAYS review-gated) ---
      const gatedProposals: { field: string; value: unknown; cite: unknown[]; confidence: number }[] = []
      let llmConfidence: number | null = null
      if (wantLlm && (v.description ?? '').trim().length >= 80) {
        let ai
        try {
          ai = await withCircuitBreaker(supabase, 'llm.openai.amenity-extract', () =>
            extractVenueAmenitiesFromText(supabase, {
              name: v.name, category: v.category, description: v.description, tags: v.tags,
              canonicalAmenities: amenitySlugs, canonicalAccessibility: accessibilitySlugs,
            }))
        } catch (e) {
          if (e instanceof CircuitOpenError) {
            await recordRun(supabase, runStarted, { processed: results.length, cleaned, filled, gated, circuit_open: true, sources, only_fillable: onlyFillable })
            return jsonResponse({ cleaned, filled, gated, circuit_open: true, results }, 200, req)
          }
          throw e
        }
        if (ai) {
          llmConfidence = ai.confidence ?? 0.5
          const citations = ai.citations ?? []
          if ((ai.confidence ?? 0) >= AUTO_APPLY_CONFIDENCE && ai.amenities?.length) {
            nextAmenities = uniqSorted(nextAmenities, ai.amenities)
            provenance.push({ field: 'amenities', source: 'llm', value: ai.amenities, confidence: ai.confidence ?? 0.8 })
          }
          // Only slugs the cited text actually supports survive the extractor's
          // evidence guard; `accessibility_refused` is everything it dropped.
          // Counted and named per reason so a gap in the evidence vocabulary
          // shows up as a rising number here rather than as a quiet absence.
          for (const r of ai.accessibility_refused ?? []) {
            evidenceRefused[r.reason] = (evidenceRefused[r.reason] ?? 0) + 1
            if (r.reason === 'unrecognised_slug' || r.reason === 'miscited') refusedDetail.push(r.detail)
          }
          if (ai.accessibility_attributes?.length) {
            gatedProposals.push({ field: 'accessibility_attributes', value: { value: ai.accessibility_attributes }, cite: citations, confidence: ai.confidence ?? 0.5 })
          }
          if (ai.accessibility_notes) {
            gatedProposals.push({ field: 'accessibility_notes', value: { value: ai.accessibility_notes }, cite: citations, confidence: ai.confidence ?? 0.5 })
          }
        }
      }

      // Classified BEFORE the write branch so a dry run reports the same split.
      const verdicts = gatedProposals.map((g) => ({ g, block: guard.blocked(v.id, g.field, g.value) }))
      const toQueue = verdicts.filter((x) => x.block === null).map((x) => x.g)
      const alreadyOpen = verdicts.filter((x) => x.block === 'open').map((x) => x.g)
      const alreadyRejected = verdicts.filter((x) => x.block === 'rejected').map((x) => x.g)
      queueSkipped += alreadyOpen.length
      queueRejected += alreadyRejected.length

      const droppedCount = ex.dropped.length
      const amenitiesChanged = JSON.stringify(nextAmenities) !== JSON.stringify((v.amenities ?? []).slice().sort())
      const accessibilityChanged = JSON.stringify(nextAccessibility) !== JSON.stringify((v.accessibility_attributes ?? []).slice().sort())

      if (!dryRun) {
        const update: Record<string, unknown> = {
          amenities: nextAmenities,
          accessibility_attributes: nextAccessibility,
          tags: nextTags,
          last_refreshed_at: new Date().toISOString(),
        }
        if (verified) update.amenities_verified = true
        if (gatedProposals.length) update.needs_attention = true
        const { error: updateError } = await supabase.from('venues').update(update).eq('id', v.id)
        if (updateError) throw updateError

        // Provenance (idempotent on venue_id,field,source).
        for (const p of provenance) {
          if (!p.value.length) continue
          await supabase.from('venue_field_provenance').upsert({
            venue_id: v.id, field: p.field, source: p.source, value: p.value, confidence: p.confidence, is_winning: true,
          }, { onConflict: 'venue_id,field,source' }).then(() => {}, () => {})
        }

        // Review-gate LLM accessibility. Skip-if-open: never touch a row a human may be
        // reading. Nothing here deletes — a proposal leaves the queue only by being
        // approved or rejected.
        for (const g of toQueue) {
          const { error: insErr } = await supabase.from('venue_review_queue').insert({
            venue_id: v.id, field: g.field, proposed_value: g.value,
            citations: g.cite, confidence: g.confidence, model: 'llm', status: 'open',
          })
          if (!insErr) {
            queued++
            // So a second proposal for the same (venue, field) in this run cannot
            // double-insert, which the pre-select alone would not catch.
            guard.markQueued(v.id, g.field)
          } else if (insErr.code === '23505') {
            // uq_erq_open refused a second open row: the database enforcing the same
            // invariant the pre-select could not see. Same outcome as a skip, not a fault.
            queueSkipped++
          } else {
            // Previously `.then(() => {}, () => {})` swallowed this, so a genuine write
            // failure and a successful queue were indistinguishable.
            queueErrors++
            console.warn(`venue_review_queue insert ${v.id}/${g.field}: ${insErr.message}`)
          }
        }

        // Quality signal (bounded — one row per processed venue).
        const coverage = Math.min(1, nextAmenities.length / 5)
        await supabase.from('venue_quality_signals').insert({
          venue_id: v.id, signal_type: 'amenity_coverage', value: Math.round(coverage * 10000) / 10000,
          source: STEP, details: { amenities: nextAmenities.length, accessibility: nextAccessibility.length, dropped: droppedCount, gated: gatedProposals.map(g => g.field), llm_confidence: llmConfidence },
        }).then(() => {}, () => {})
      }

      status = 'done'
      if (droppedCount > 0 || amenitiesChanged) cleaned++
      if (amenitiesChanged && nextAmenities.length > (v.amenities?.length ?? 0)) filled++
      if (gatedProposals.length) gated++
      results.push({
        id: v.id, name: v.name, amenities: nextAmenities.length, accessibility: nextAccessibility.length,
        dropped: droppedCount, gated: gatedProposals.map(g => g.field), accessibility_changed: accessibilityChanged,
        ...(toQueue.length ? { queued: toQueue.map(g => g.field) } : {}),
        ...(alreadyOpen.length ? { already_open: alreadyOpen.map(g => g.field) } : {}),
        ...(alreadyRejected.length ? { already_rejected: alreadyRejected.map(g => g.field) } : {}),
      })
    } catch (e) {
      status = 'failed'
      results.push({ id: v.id, status: 'error', error: e instanceof Error ? e.message : String(e) })
    }
    await logStep(supabase, v.id, status, started, dryRun)
  }

  // queue_* keys are omitted when zero so their presence carries meaning, matching how
  // the run summary already treats circuit_open.
  const queueSummary = {
    ...(queued ? { queued } : {}),
    ...(queueSkipped ? { queue_skipped: queueSkipped } : {}),
    ...(queueRejected ? { queue_rejected_before: queueRejected } : {}),
    ...(queueErrors ? { queue_errors: queueErrors } : {}),
    ...(guard.precheckFailed ? { queue_precheck_failed: true } : {}),
    ...(Object.keys(evidenceRefused).length ? { accessibility_evidence_refused: evidenceRefused } : {}),
    ...(refusedDetail.length ? { accessibility_evidence_notes: refusedDetail.slice(0, 25) } : {}),
  }

  if (!dryRun && !venueIds?.length) {
    await recordRun(supabase, runStarted, { processed: venues.length, cleaned, filled, gated, ...queueSummary, sources, only_fillable: onlyFillable })
  }
  return jsonResponse({ processed: venues.length, cleaned, filled, gated, ...queueSummary, dry_run: dryRun, sources, results }, 200, req)
})

/** Write a run summary to admin_automation_runs so the admin panel can see real
 *  outcomes (cron.job_run_details only shows that net.http_post enqueued). */
async function recordRun(
  supabase: ReturnType<typeof getServiceClient>,
  startedAt: Date,
  summary: Record<string, unknown>,
) {
  const { data: a } = await supabase
    .from('admin_automations').select('id').eq('slug', AUTOMATION_SLUG).maybeSingle()
  await supabase.from('admin_automation_runs').insert({
    automation_id: a?.id ?? null,
    automation_slug: AUTOMATION_SLUG,
    started_at: startedAt.toISOString(),
    finished_at: new Date().toISOString(),
    status: summary.circuit_open ? 'error' : 'success',
    items_examined: (summary.processed as number) ?? 0,
    items_changed: ((summary.filled as number) ?? 0) + ((summary.gated as number) ?? 0),
    summary,
  }).then(() => {}, () => {})
  await supabase.from('admin_automations')
    .update({ last_run_at: startedAt.toISOString(), last_run_status: summary.circuit_open ? 'error' : 'success' })
    .eq('slug', AUTOMATION_SLUG).then(() => {}, () => {})
}

async function logStep(supabase: ReturnType<typeof getServiceClient>, venueId: string, status: string, started: number, dryRun: boolean) {
  if (dryRun) return
  await supabase.from('enrichment_log').insert({
    entity_type: 'venue', entity_id: venueId, step: STEP, status, duration_ms: Date.now() - started,
  }).then(() => {}, () => {})
}
