// city-agentic-enrich — the queer moat. For thin / low-completeness cities, fetch
// grounding sources (Wikipedia extract + official site) and extract queer-aware
// travel fields. Hybrid-by-confidence for NARRATIVE fields (auto-fill empty cols at
// >=0.8). SAFETY-SENSITIVE fields (lgbt_friendly_rating, editorial_hook,
// best_time_to_visit) are ALWAYS routed to city_review_queue — never auto-published —
// and the rating is only queued when backed by citations. safety_notes is composed
// deterministically elsewhere (compose_safety_note / city safety backfill).
// LLM-gated: circuit-broken + per-day cap.
//
// best_time_to_visit joined the gated set on 2026-09-12 because the voice adoption
// changed what the model is willing to say. Measured across all 209 cities this
// composer had ever touched, it returned null 209/209 — conservatism this codebase
// treats as correct, not as a gap. The first `voice: 'compact'` A/B filled it on 2 of
// 5 cities, and one of the two was WRONG: it dated the Busan Queer Culture Festival to
// "June or July" (it is a September/October event; June/July is Seoul's). Chillán's was
// right. A travel-timing recommendation is the one narrative field that reaches past
// the grounding sources by construction — the sources say what a city IS, not when to
// go — so at a 0.8 auto-publish bar it is a fabrication surface. No regex sees this:
// styleguide_content_drift() scores vocabulary, and the sentence carried no avoid
// phrase at all. Gate the field, keep the voice.
//
// Auth: X-Webhook-Secret (cron) or admin/service-role.
// Body: { batch_limit?, dry_run?, city_ids?, daily_cap?, skip_gated?, voice? }.
//
// `voice` selects the editorial-standard arm ('off' | 'compact' | 'core' |
// 'full'). It ships 'off'; the production lever is
// admin_automations.conditions.voice on slug `city_agentic_enrich`, flippable
// with a plain UPDATE. Pair the body param with dry_run to A/B two arms on the
// same cities without writing anything — the dry-run result carries the
// generated proposal for exactly that comparison.

import { getCorsHeaders, getServiceClient, requireInternalOrAdmin, jsonResponse } from '../_shared/supabase-client.ts'
import { hasValidWebhookSecret } from '../_shared/webhook-auth.ts'
import { withCircuitBreaker, CircuitOpenError } from '../_shared/circuit-breaker.ts'
import { consumeLlmBudget } from '../_shared/llm-budget.ts'
import { researchEnrichCityFromSources, type CityMoatEnrichment, type VoiceSetting } from '../_shared/ai-enrichment.ts'
import { fetchPageText } from '../_shared/enrich-harness.ts'
import { cityNameCandidates } from '../_shared/city-name-normalize.ts'
import { cityWikiVerdict, regionQualifiedTitle } from '../_shared/city-wiki-guard.ts'
import { loadReviewQueueGuard } from '../_shared/review-queue-guard.ts'
import { isSelfQuote } from '../_shared/city-self-quote.ts'
import { hasCityReviewEvidence } from '../_shared/city-review-evidence.ts'

// The fields this composer review-gates. `safety_notes` is deliberately absent — it is
// composed deterministically by compose_safety_note() and is not an LLM proposal.
const CITY_GATED_FIELDS = ['lgbt_friendly_rating', 'editorial_hook', 'best_time_to_visit'] as const

const DEFAULT_BATCH_LIMIT = 5
const DEFAULT_DAILY_CAP = 120
const COMPLETENESS_CEILING = 70     // only enrich cities below this
const STEP = 'city-agentic-enrich'
const AUTO_APPLY_CONFIDENCE = 0.8
const GET_TIMEOUT = 10_000
const MAX_BODY_BYTES = 400_000
const WP_UA = 'QueerGuideBot/1.0 (https://queer.guide; contact@queer.guide)'
const _GATED_FIELDS = ['lgbt_friendly_rating', 'editorial_hook'] as const

/**
 * Advance the selector's round-robin cursor for a city this run could not process.
 *
 * `cities_due_for_refresh` orders by `last_refreshed_at ASC NULLS FIRST`, and the only
 * writer of that column on the success path is the main UPDATE far below — which a
 * `no_sources` / `no_ai` skip returns BEFORE reaching. So an unprocessable city was
 * never stamped, stayed at the head of the work list forever, and every subsequent run
 * re-skipped it before reaching anything new.
 *
 * MEASURED ON PROD, 2026-10-03, from this function's own `enrichment_log`: across the
 * last 8 hourly runs (40 batch slots at batch_limit 5) there were 25 `skipped:
 * no_sources` and 15 `done`, spread over just 10 DISTINCT cities. Each run burned 3-4
 * slots re-skipping the same clog and did one unit of real work — which is why Khandwa
 * was re-enriched at 06:24, 07:24, 08:24 and 09:24 on one morning, destroying and
 * re-creating its open review rows each time. The head of the list has been pinned since
 * 2026-09-06: Westmount, Del Rey Oaks, South Jordan and Federal Way were still carrying
 * that stamp four weeks later.
 *
 * This is the rule CLAUDE.md already states — "`last_refreshed_at` is the selector's
 * round-robin cursor, so it MUST be stamped on every visit" — which that entry recorded
 * after an earlier skip-the-no-op-UPDATE optimisation dropped the sweep from 36/40 to
 * 0/40 per batch. Same defect, re-introduced on the skip paths only.
 *
 * DO NOT be talked out of this by a corpus-wide throughput number. "292 cities stamped
 * in 24h" looks healthy and is dominated by `city-factual-backfill`, a different
 * producer writing the same column. Only this function's own log measures this function.
 *
 * Writes the cursor and a reason, and NOTHING else — no `needs_attention`, no quality
 * signal. A city we could not read is not a city with a problem to flag, and the column
 * fans out through the geo spine into `search_reindex_queue`, so the write stays minimal.
 * At ~3 skips an hour that is ~75 writes a day.
 */
async function stampCursor(
  supabase: ReturnType<typeof getServiceClient>,
  city: { id: string; enrichment_status?: unknown },
  reason: string,
  dryRun: boolean,
): Promise<void> {
  if (dryRun) return
  const prior = (city.enrichment_status ?? {}) as Record<string, unknown>
  const at = new Date().toISOString()
  try {
    const { error } = await supabase
      .from('cities')
      .update({
        last_refreshed_at: at,
        enrichment_status: { ...prior, agentic_skip: { at, reason } },
      })
      .eq('id', city.id)
    // Supabase database failures resolve with `{ error }`; they do not reject the
    // promise. Inspect the result so a failed cursor write is observable.
    if (error) console.warn(`[${STEP}] cursor stamp failed for ${city.id}: ${error.message}`)
  } catch (error) {
    // Never let a failed cursor write abort the batch: the next city is still worth
    // trying, and the only cost of a lost stamp is one more re-skip.
    console.warn(`[${STEP}] cursor stamp failed for ${city.id}: ${error}`)
  }
}

const fetchCityPage = (url: string) =>
  fetchPageText(url, {
    userAgent: 'Mozilla/5.0 (compatible; QueerGuide-CityEnrich/1.0)',
    maxBytes: MAX_BODY_BYTES,
    timeoutMs: GET_TIMEOUT,
  })

// Full-text plaintext extract (not just the lead paragraph) so the model has
// real material to ground queer-relevant fields on.
async function fetchWikipediaExtract(query: string): Promise<string | null> {
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles=${encodeURIComponent(query)}`
    const r = await fetch(url, { headers: { 'User-Agent': WP_UA, Accept: 'application/json' } })
    if (!r.ok) return null
    const d = await r.json()
    const pages = d?.query?.pages
    if (!pages) return null
    for (const k of Object.keys(pages)) {
      const ex = pages[k]?.extract
      if (typeof ex === 'string' && ex.trim().length > 120) return ex
    }
    return null
  } catch { return null }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: getCorsHeaders(req) })

  const supabase = getServiceClient()
  if (!hasValidWebhookSecret(req, 'CITY_QUALITY_WEBHOOK_SECRET')) {
    const auth = await requireInternalOrAdmin(req, supabase)
    if (auth instanceof Response) return auth
  }

  const body = await req.json().catch(() => ({}))
  const batchLimit: number = body.batch_limit ?? DEFAULT_BATCH_LIMIT
  const dailyCap: number = body.daily_cap ?? DEFAULT_DAILY_CAP
  const dryRun: boolean = body.dry_run ?? false
  const cityIds: string[] | undefined = body.city_ids
  // Suppress the review-gated proposals. Used during operator backfills: this
  // function queues lgbt_friendly_rating / editorial_hook for human approval,
  // and 692 such items are already open and unreviewed since 2026-06-28. A bulk
  // sweep would grow that backlog into the thousands while nobody is draining it.
  const skipGated: boolean = body.skip_gated ?? false

  // --- Editorial voice: rollout lever, not a constant -----------------------
  // Measured on 328 real runs before this shipped: 16.8% of generated
  // descriptions and 21.8% of hooks carried a styleguide avoid phrase, and
  // `vibrant` alone was 95 of ~124 hits. That is the number this exists to move.
  //
  // It ships `off`. This is a LIVE pipeline writing to published city columns,
  // and the arm that runs by default must be the one that was measured, not the
  // one that looked right — prepending ~13.5k characters to a 1.8k bare-JSON
  // prompt is exactly the change that can silently stop returning parseable
  // JSON, which degrades to "nothing enriched" rather than to bad content.
  //
  // Precedence: an explicit body param (the A/B, used with dry_run) beats the
  // registry, which is the production lever — flip it with a plain UPDATE on
  // admin_automations.conditions, no migration and no deploy, the same shape as
  // the dedup sweep's `mode`.
  const VOICE_VALUES: readonly string[] = ['off', 'compact', 'core', 'full']
  let voice: VoiceSetting = 'off'
  if (typeof body.voice === 'string' && VOICE_VALUES.includes(body.voice)) {
    voice = body.voice as VoiceSetting
  } else {
    const { data: reg } = await supabase
      .from('admin_automations').select('conditions').eq('slug', 'city_agentic_enrich').maybeSingle()
    const want = (reg?.conditions as Record<string, unknown> | null)?.voice
    // An unrecognised value falls back to `off` rather than throwing: a typo in
    // a hand-edited registry row must not take the hourly cron down.
    if (typeof want === 'string' && VOICE_VALUES.includes(want)) voice = want as VoiceSetting
  }

  // Daily cap — central llm_budget ledger (migration 20260817090000; STEP is
  // the caller_key, seeded 120/day): probe with n=0 (spends nothing), then one
  // consume per LLM attempt in the loop. body.daily_cap can only LOWER the
  // effective cap for a run; raising it past the ledger cap needs an UPDATE on
  // llm_budget. RPC missing (fn deployed ahead of the migration) → the legacy
  // enrichment_log count keeps the old behavior unchanged.
  const probe = await consumeLlmBudget(supabase, STEP, 0)
  const budgetDegraded = probe.degraded
  let remaining: number
  if (budgetDegraded) {
    const since = new Date(); since.setUTCHours(0, 0, 0, 0)
    const { count: doneToday } = await supabase
      .from('enrichment_log').select('id', { count: 'exact', head: true })
      .eq('step', STEP).eq('status', 'done').gte('created_at', since.toISOString())
    if (!cityIds?.length && (doneToday ?? 0) >= dailyCap) {
      return jsonResponse({ enriched: 0, capped: true, done_today: doneToday, daily_cap: dailyCap }, 200, req)
    }
    remaining = cityIds?.length ? batchLimit : Math.min(batchLimit, dailyCap - (doneToday ?? 0))
  } else {
    const capEff = body.daily_cap != null ? Math.min(dailyCap, probe.cap ?? dailyCap) : (probe.cap ?? dailyCap)
    const left = Math.max(0, capEff - (probe.spent ?? 0))
    if (!cityIds?.length && left <= 0) {
      return jsonResponse({ enriched: 0, capped: true, done_today: probe.spent, daily_cap: capEff }, 200, req)
    }
    remaining = cityIds?.length ? batchLimit : Math.min(batchLimit, left)
  }

  let query = supabase
    .from('cities')
    .select('id, name, slug, region_name, description, best_time_to_visit, local_customs, official_website, completeness_score, enrichment_status, wikipedia_title, country_id, countries(name, equality_score, lgbti_criminalization)')
    .is('duplicate_of_id', null)
  if (cityIds?.length) {
    query = query.in('id', cityIds)
  } else {
    query = query
      .not('slug', 'like', 'tmp-%')
      .lt('completeness_score', COMPLETENESS_CEILING)
      .order('completeness_score', { ascending: true })
      // Tiebreaker. Without it a stable low-completeness tail is re-picked every
      // hour while the daily cap burns on the same cities.
      .order('last_refreshed_at', { ascending: true, nullsFirst: true })
      .limit(remaining)
  }
  const { data: cities, error } = await query
  if (error) return jsonResponse({ error: error.message, success: false }, 500, req)
  if (!cities?.length) return jsonResponse({ enriched: 0, message: 'no thin cities to enrich' }, 200, req)

  let enriched = 0, gated = 0, skipped = 0, queueRejected = 0

  // This composer KEEPS its delete-then-insert — it legitimately re-proposes as its
  // grounding sources change, which is why the outgoing value is audited rather than
  // preserved. So only the REJECTED half of the guard applies here: overwriting an OPEN
  // row is the design, but re-offering a proposal a human already refused, unchanged, is
  // the treadmill. `uq_erq_open` cannot express that — it covers `status='open'` only.
  const guard = await loadReviewQueueGuard(supabase, {
    view: 'city_review_queue',
    idColumn: 'city_id',
    fields: CITY_GATED_FIELDS,
    ids: cities.map((c) => c.id),
    // The rating's decision is the INTEGER. `rationale` is free prose this model
    // rewrites on every run, so comparing the whole payload meant a rejected rating
    // came straight back: measured on prod, Khandwa's rating 3 was rejected on
    // 2026-10-01 and re-offered on 2026-10-03 as the same 3 with a reworded rationale.
    // Only this field is normalised — a hook and a best_time_to_visit ARE their prose,
    // so for them the whole value is the decision and byte equality is correct.
    normalizeValue: (field, value) => {
      if (field !== 'lgbt_friendly_rating') return value
      const v = (value ?? {}) as Record<string, unknown>
      return { value: v.value, scale: v.scale }
    },
  })
  const results: Array<Record<string, unknown>> = []

  for (const c of cities) {
    const started = Date.now()
    let status = 'skipped'
    let failReason: string | null = null
    try {
      // Grounding sources: Wikipedia extract + official site page.
      const country = (c.countries as { name?: string } | null)?.name
      const sources: { url: string; text: string }[] = []
      // Prefer the enwiki sitelink title cached by city-factual-backfill. Looking
      // the page up by cities.name is what produced 3,590 `no_sources` skips in
      // 30 days — the import residue ("Kapstadt, Südafrika") 404s the title API.
      const titles = c.wikipedia_title
        ? [c.wikipedia_title]
        : cityNameCandidates(c.name, { country }).queries
      let wpExtract: string | null = null
      let wpTitle: string | null = null
      for (const t of titles) {
        wpExtract = await fetchWikipediaExtract(t)
        if (wpExtract) { wpTitle = t; break }
      }

      // The extract must actually be about THIS city. `redirects=1` follows a bare
      // name wherever it leads, so "Daphne" served the Greek myth and auto-published
      // it to /city/daphne; a disambiguation page carries a long enough extract to
      // pass the length check and reads to the model as "no information available".
      // See _shared/city-wiki-guard.ts for the 14 measured rows.
      const identity = { name: c.name, region_name: c.region_name, countryName: country }
      let wpVerdict = cityWikiVerdict(wpExtract, identity)
      if (!wpVerdict.adopt && wpExtract) {
        // Retry under Wikipedia's own convention for a shared name. Reachable ONLY
        // after a refusal, so a city that resolves correctly today never enters this
        // path — which is why the retry needs no separate false-positive measurement.
        const qualified = regionQualifiedTitle(identity)
        if (qualified) {
          const retry = await fetchWikipediaExtract(qualified)
          const retryVerdict = cityWikiVerdict(retry, identity)
          if (retryVerdict.adopt) {
            wpExtract = retry
            wpTitle = qualified
            wpVerdict = retryVerdict
          }
        }
      }
      const wikiRefused = !!wpExtract && !wpVerdict.adopt
      if (wikiRefused) {
        console.log(`[city-agentic-enrich] wiki source refused for ${c.name}: ` +
          `${wpVerdict.reason}${wpVerdict.detail ? ` — ${wpVerdict.detail}` : ''}`)
        wpExtract = null
      }

      if (wpExtract) sources.push({ url: `https://en.wikipedia.org/wiki/${encodeURIComponent(wpTitle ?? c.name)}`, text: wpExtract })
      if (c.official_website) { const site = await fetchCityPage(c.official_website); if (site) sources.push({ url: c.official_website, text: site }) }
      // A refused wiki source must NOT fall through to the existing description: that
      // description was written from the same bad article, so re-feeding it launders
      // the wrong subject into a fresh run. Prose may not vouch for its own source.
      if (c.description && !wpExtract && !wikiRefused) sources.push({ url: 'existing', text: c.description })
      if (!sources.length) { skipped++; results.push({ id: c.id, status: 'no_sources' }); await logStep(supabase, c.id, status, started, dryRun, 'no_sources'); await stampCursor(supabase, c, 'no_sources', dryRun); continue }

      // Destination safety context.
      let safetyContext: string | undefined
      const co = c.countries as { name?: string; equality_score?: number; lgbti_criminalization?: Record<string, unknown> } | null
      if (co) {
        const crim = (co.lgbti_criminalization ?? {}) as Record<string, unknown>
        const legal = crim.legal === false ? `criminalized${typeof crim.penalty === 'string' && crim.penalty ? ` (${crim.penalty})` : ''}`
          : crim.legal === true ? 'legal' : 'n/a'
        safetyContext = `${co.name}: equality_score=${co.equality_score ?? 'n/a'}, legal_status=${legal}`
      }

      // Central budget: one unit per LLM attempt (no_sources skips above never
      // consume). Explicit city_ids runs keep their historical cap bypass — a
      // denial then just goes unrecorded.
      if (!budgetDegraded) {
        const spend = await consumeLlmBudget(supabase, STEP, 1)
        if (!spend.allowed && !cityIds?.length) {
          return jsonResponse({ enriched, gated, skipped, capped: true, daily_cap: spend.cap, results }, 200, req)
        }
      }

      let ai: CityMoatEnrichment | null = null
      try {
        ai = await withCircuitBreaker(supabase, 'llm.openai.city-enrich', () =>
          researchEnrichCityFromSources(supabase, {
            name: c.name, country, region: c.region_name, existingDescription: c.description, sources, safetyContext,
            voice,
          }))
      } catch (e) {
        if (e instanceof CircuitOpenError) return jsonResponse({ enriched, gated, skipped, circuit_open: true, results }, 200, req)
        throw e
      }
      if (!ai) { skipped++; results.push({ id: c.id, status: 'no_ai' }); await logStep(supabase, c.id, status, started, dryRun, 'no_ai'); await stampCursor(supabase, c, 'no_ai', dryRun); continue }

      const confidence = typeof ai.confidence === 'number' ? ai.confidence : 0.5
      const highConf = confidence >= AUTO_APPLY_CONFIDENCE
      const citations = Array.isArray(ai.citations) ? ai.citations : []

      // --- Auto-apply NARRATIVE fields (empty only, high confidence) ---
      const update: Record<string, unknown> = {}
      if (highConf) {
        if (ai.description && (!c.description || String(c.description).trim().length < 80)) update.description = ai.description
        if (ai.local_customs && !c.local_customs) update.local_customs = ai.local_customs
      }
      update.enrichment_status = { ...(c.enrichment_status ?? {}), agentic: { at: new Date().toISOString(), confidence, ...ai } }
      update.last_refreshed_at = new Date().toISOString()

      // --- Review-gate SAFETY-SENSITIVE fields (never auto-publish) ---
      const queued: string[] = []
      // Per-field citation sets. `citeFor` is deliberately the ONLY way a proposal
      // gets citations: the previous code gated the rating on `citations.length > 0`
      // — ANY citation, for any field — while attaching only the rating-scoped
      // subset, so a rating could be queued with an EMPTY cite list while the gate
      // read as satisfied. Measured on the 7 rows open 2026-10-01: Daegu and Khandwa
      // were queued citing a bare Wikipedia geography sentence that says nothing
      // about LGBTQ+ status, which is what "MUST be cited" was meant to prevent.
      //
      // A citation that quotes OUR OWN injected `safetyContext` is not a citation.
      // That string is built two blocks up from `countries.equality_score` — a number
      // computed by `_shared/equality-score.ts`, published by nobody — and the model
      // routinely hands it back as a verbatim `quote` attributed to
      // `https://ilga.org/maps-sexual-orientation-laws`. ILGA publishes no such score.
      // Measured on prod 2026-10-01: 245 of 383 APPROVED rating rows quote an
      // `equality_score=` string, 180 of them attributed to ilga.org — so the
      // "citation-backed" requirement was being satisfied by our own derived data,
      // laundered through the model and dressed as an external authority.
      // We know the exact string we injected, so this is detectable rather than a
      // judgement call. Dropping it means a rating whose ONLY support is our own
      // number is not produced at all, which is the correct outcome: the country
      // score is already published on the country page and needs no city row.
      //
      // The prose-restatement half of this test — and the measurements behind it —
      // live in `_shared/city-self-quote.ts` so they can be unit-tested; the comment
      // above states why the `=` spelling alone is no longer sufficient.
      const selfQuote = (x: { quote?: unknown }) =>
        isSelfQuote(x, co?.equality_score ?? null, safetyContext)
      const citeFor = (...names: string[]) =>
        citations.filter(x => names.includes(String(x?.field ?? '')) && !selfQuote(x))
      const ratingCite = citeFor('lgbt_friendly_rating', 'rating')
      const hookCite = citeFor('editorial_hook', 'hook')
      const bestTimeCite = citeFor('best_time_to_visit', 'best_time')
      const ratingValid = typeof ai.lgbt_friendly_rating === 'number'
        && Number.isFinite(ai.lgbt_friendly_rating)
        && hasCityReviewEvidence('lgbt_friendly_rating', ratingCite)
      const gatedProposals: { field: string; value: unknown; cite: typeof citations }[] = []
      if (ratingValid) {
        const r = Math.max(1, Math.min(5, Math.round(ai.lgbt_friendly_rating as number)))
        gatedProposals.push({ field: 'lgbt_friendly_rating', value: { value: r, scale: '1-5', rationale: ai.rating_rationale ?? null }, cite: ratingCite })
      }
      // safety_notes is no longer LLM-generated — it is composed deterministically by
      // the SQL compose_safety_note() / city safety backfill (migration 20260608000001).
      if (ai.editorial_hook && hasCityReviewEvidence('editorial_hook', hookCite)) gatedProposals.push({ field: 'editorial_hook', value: { value: ai.editorial_hook }, cite: hookCite })
      // Still fill-if-empty: a city that already carries a best_time_to_visit keeps it,
      // and queueing a proposal against it would invite a reviewer to overwrite curated
      // text. Deliberately NOT gated on highConf, following editorial_hook — a human
      // reads it either way and the row carries its own confidence.
      if (ai.best_time_to_visit && !c.best_time_to_visit) {
        if (hasCityReviewEvidence('best_time_to_visit', bestTimeCite)) {
          gatedProposals.push({
            field: 'best_time_to_visit',
            value: { value: ai.best_time_to_visit },
            cite: bestTimeCite,
          })
        }
      }

      if (skipGated) gatedProposals.length = 0
      // Do not resurrect needs_attention when every generated proposal has already
      // been rejected. Open proposals still keep the flag because this composer
      // intentionally refreshes them when its grounding changes.
      if (gatedProposals.some((g) => guard.blocked(c.id, g.field, g.value) !== 'rejected')) {
        update.needs_attention = true
      }

      if (!dryRun) {
        await supabase.from('cities').update(update).eq('id', c.id)

        // A re-visit DELETEs the open row and INSERTs a new one, so the proposal a
        // reviewer read is destroyed with no trace: `city_consensus_audit` records the
        // field names and citations of each run but never the proposed VALUE, and the
        // queue keeps no tombstone. Measured on Haapsalu, which is re-enriched roughly
        // every nine hours: a wrong `best_time_to_visit` naming a spring film festival
        // as a summer one was read, reported, and gone before anyone could act on it —
        // unreconstructable afterwards, because nothing anywhere had kept the text.
        //
        // That is the "human decisions silently discarded" failure one step earlier: the
        // PROPOSAL is discarded rather than the decision, so no queue-depth sentinel can
        // see it either. Capture the outgoing value BEFORE the delete.
        const superseded: Record<string, unknown>[] = []
        const supersededUnreadable: string[] = []

        for (const g of gatedProposals) {
          // `uq_erq_open (entity_type, entity_id, field) WHERE status='open'` guarantees
          // at most one match, so maybeSingle is exact; more than one would surface as an
          // error rather than silently taking the first.
          const { data: prior, error: priorErr } = await supabase
            .from('city_review_queue')
            .select('id, proposed_value, confidence, created_at')
            .eq('city_id', c.id).eq('field', g.field).eq('status', 'open')
            .maybeSingle()

          if (priorErr) {
            // Never let a failed read be indistinguishable from "nothing was replaced" —
            // absence of evidence must not be recorded as evidence of absence.
            supersededUnreadable.push(g.field)
          } else if (prior && JSON.stringify(prior.proposed_value) !== JSON.stringify(g.value)) {
            // Only a CHANGED proposal supersedes anything. This composer re-publishes
            // byte-identical text routinely, and recording that every nine hours would
            // bury the real replacements in noise.
            superseded.push({
              field: g.field,
              previous_value: prior.proposed_value,
              previous_confidence: prior.confidence ?? null,
              proposed_at: prior.created_at ?? null,
              queue_id: prior.id ?? null,
            })
          }

          if (guard.blocked(c.id, g.field, g.value) === 'rejected') {
            // Refused before, unchanged since. Do not delete, do not re-insert.
            queueRejected++
            continue
          }

          await supabase.from('city_review_queue').delete().eq('city_id', c.id).eq('field', g.field).eq('status', 'open')
          await supabase.from('city_review_queue').insert({
            city_id: c.id, field: g.field, proposed_value: g.value,
            // NO fallback to the full `citations` list. It used to read
            // `g.cite.length ? g.cite : citations`, so a field with no citation of
            // its own was shown ANOTHER field's evidence — and a reviewer has no way
            // to tell that apart from a real one. Measured on prod 2026-10-01: all 6
            // open `editorial_hook` rows and the one `best_time_to_visit` row
            // ("January to August", Da Nang) displayed the citation
            // `{field: lgbt_friendly_rating, url: ilga.org, quote: "Vietnam:
            // equality_score=73, legal_status=legal"}` as their basis — an equality
            // score offered as the source for a travel-timing claim.
            // Missing evidence is rejected before queueing. Every gated city
            // field now requires its own usable source quotation.
            citations: g.cite, confidence, model: 'gpt-4o-mini', status: 'open',
          })
          queued.push(g.field)
        }
        await supabase.from('city_quality_signals').insert({
          city_id: c.id, signal_type: 'enrichment', value: Math.round(confidence * 10000) / 10000,
          source: STEP, details: { applied: Object.keys(update).filter(k => !['enrichment_status', 'last_refreshed_at', 'needs_attention'].includes(k)), gated: queued },
        })
        await supabase.from('city_consensus_audit').insert({
          city_id: c.id, field: queued.join(','), winning_source: 'llm', confidence,
          action: queued.length ? 'review_gated' : 'auto_commit',
          details: {
            auto_fields: Object.keys(update).filter(k => !['enrichment_status', 'last_refreshed_at', 'needs_attention'].includes(k)),
            gated_fields: queued,
            citations,
            // Both keys are omitted when empty: a run that replaced nothing should not
            // add an empty array to every audit row. Their ABSENCE therefore means "no
            // open proposal was overwritten", which is only true because a failed read
            // lands in `superseded_unreadable` instead of vanishing.
            ...(superseded.length ? { superseded } : {}),
            ...(supersededUnreadable.length ? { superseded_unreadable: supersededUnreadable } : {}),
          },
        }).then(() => {}, () => {})
      }

      status = 'done'
      const autoCount = Object.keys(update).filter(k => !['enrichment_status', 'last_refreshed_at', 'needs_attention'].includes(k)).length
      if (autoCount) enriched++
      if (queued.length) gated++
      // A dry run that hides what the model produced cannot be used to evaluate
      // a prompt change — which is the only way to compare voice arms on real
      // sources without writing. Dry-run only: the live response stays a
      // counts-and-ids summary.
      results.push({
        id: c.id, name: c.name, confidence, auto_filled: autoCount, gated: queued,
        ...(dryRun
          ? {
              proposal: {
                description: ai.description ?? null,
                editorial_hook: ai.editorial_hook ?? null,
                best_time_to_visit: ai.best_time_to_visit ?? null,
                local_customs: ai.local_customs ?? null,
                lgbt_friendly_rating: ai.lgbt_friendly_rating ?? null,
                citations: citations.length,
              },
              voice_profile: ai.voice_profile ?? voice,
              voice_system_chars: ai.voice_system_chars ?? null,
            }
          : {}),
      })
    } catch (e) {
      status = 'failed'
      failReason = (e instanceof Error ? e.message : String(e)).slice(0, 200)
      results.push({ id: c.id, status: 'error', error: failReason })
    }
    await logStep(supabase, c.id, status, started, dryRun, failReason)
  }

  return jsonResponse({
    enriched, gated, skipped,
    ...(queueRejected ? { queue_rejected_before: queueRejected } : {}),
    ...(guard.precheckFailed ? { queue_precheck_failed: true } : {}),
    skip_gated: skipGated, dry_run: dryRun, voice, results,
  }, 200, req)
})

/**
 * Every non-done outcome carries a reason. Without one, 3,590 identical bare
 * `skipped` rows over 30 days were indistinguishable from "nothing to do" — which
 * is exactly how this function's starvation went unnoticed.
 */
async function logStep(
  supabase: ReturnType<typeof getServiceClient>, cityId: string, status: string,
  started: number, dryRun: boolean, reason?: string | null,
) {
  if (dryRun) return
  await supabase.from('enrichment_log').insert({
    entity_type: 'city', entity_id: cityId, step: STEP, status,
    error_message: status === 'done' ? null : (reason ?? null),
    duration_ms: Date.now() - started,
  }).then(() => {}, () => {})
}
