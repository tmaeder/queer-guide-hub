import { parseIngestionCohort } from '../_shared/ingestion-cohort.ts'
import { findGayOutOrganizationCandidates } from './gayout-organizations.ts'
import { requireGayOutCandidateSearch } from './gayout.ts'
import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import {
  rpcWithBatchBreaker,
  createBatchCircuitChecker,
  CircuitOpenError,
  type BatchCircuitChecker,
} from '../_shared/circuit-breaker.ts'
import { logPipelineError } from '../_shared/pipeline-error-log.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import {
  DEDUP_REGISTRY,
  decideCandidate,
  applyProductVerdicts,
  composeStagingEmbedText,
  type EntityType,
  type RawCandidate,
  type GuardContext,
} from '../_shared/dedup-engine.ts'
import { resolveDedupEntityType, dedupDecisionEntityType } from '../_shared/content-registry.ts'
import { bookIdentity } from '../_shared/marketplace-book-identity.ts'
import { rssCanonicalMatch, rssMatchedReviewStatus, rssNewsIdentity } from '../_shared/rss-news-identity.ts'
import { applySemanticEventTimeGaps, semanticOnlyEventIds } from '../_shared/event-semantic-occurrence.ts'
import { applyBernIcalTimeGaps, createBernIcalLoader } from '../_shared/bern-lgbt-occurrence.ts'

// ============================================================
// Pipeline Deduplicate — unified, config-driven (2026-06-23)
//
// Per-type matching now flows through ONE path:
//   1. deterministic blocker RPC (find_*_duplicate_candidates) — precision
//   2. generic semantic KNN blocker (find_semantic_duplicate_candidates) — recall
//   3. pure engine (_shared/dedup-engine.ts) fuses the signals + applies
//      geo/time/country conflict guards and decides duplicate / merge_candidate
//      / unique. Semantic can RAISE recall but NEVER auto-merges alone.
//
// Preserved from the previous implementation:
//   * every dedup RPC wrapped in a circuit breaker; circuit-open ⇒ leave the
//     item 'pending' for a later retry.
//   * EVERY decision (incl. 'unique') journaled to scraper_dedupe_decisions via
//     record_dedup_decision; news ALSO keeps its news_dedup_audit row.
//   * review_queue insert is hard-failed (rolls dedup_status back to pending).
//   * news fingerprint short-circuit (always non-null after 20260415170400).
// ============================================================

const CF_ACCOUNT_ID = Deno.env.get('CLOUDFLARE_ACCOUNT_ID') || ''
const CF_API_TOKEN = Deno.env.get('CLOUDFLARE_API_TOKEN') || ''
const EMBED_MODEL = '@cf/baai/bge-m3' // 1024-d, must match workers/ingest stored vectors

interface SemRow { entity_id: string; score: number; distance_m: number | null; country: string | null; title?: string | null }

/** Build the deterministic blocker RPC args for a type from normalized_data. */
// Exported for _tests/dedup-det-args.test.ts. The venue branch's NULL domain is
// a deliberate safety property rather than an oversight (see the comment on that
// case), and a property that only exists in a comment is one nobody is told they
// have broken.
export function buildDetArgs(type: EntityType, n: Record<string, unknown>, isHotel: boolean): Record<string, unknown> | null {
  const loc = (n.location ?? {}) as Record<string, unknown>
  const c = (n.contacts ?? {}) as Record<string, unknown>
  const meta = (n.metadata ?? {}) as Record<string, unknown>
  switch (type) {
    case 'event': {
      const dates = (n.dates ?? {}) as Record<string, unknown>
      const startDate = (n.start_date as string) ?? (dates.start as string) ?? null
      if (!startDate) return null
      return {
        p_title: String(n.title ?? n.name ?? ''),
        p_start_date: startDate,
        p_venue_id: (n.venue_id as string) ?? null,
        p_city: (loc.city as string) ?? (n.city as string) ?? null,
        p_lat: loc.lat ?? n.latitude ?? null,
        p_lng: loc.lng ?? n.longitude ?? null,
        p_edition: (n.edition as string) ?? null,
        p_limit: 10,
      }
    }
    case 'venue':
    case 'hotel': {
      // p_city_id stays null because staging genuinely has no city_id — measured
      // across 8,161 venue staging rows over 60 days, ZERO carry one, while 8,081
      // carry `location.city` text and 8,016 carry `location.address`. Until
      // 20330101100600 those two were simply dropped on the floor here, which made
      // three of the RPC's branches (despaced_exact 0.96, core_token 0.92,
      // address_name_proximity) structurally unreachable at ingest along with the
      // functional indexes built for them.
      //
      // p_city drives text-keyed name matching scored 0.88 — below the 0.90 auto
      // bar in dedup-engine.ts, because `cities` cannot represent Portland ME vs
      // Portland OR and a name-keyed city-text match is evidence, not proof.
      // p_country drives the country veto that stopped a Berlin "Village" from
      // merging into an Osaka one at score 1.000.
      //
      // p_phone_e164 / p_email / p_website_domain are ALWAYS NULL here, because
      // `contacts` on a venue staging row contains exactly one key — `website`.
      // Measured 2026-09-10 over 7,962 rows from the last 30 days:
      // phone_e164 0/7,962, email_lower 0/7,962, website_domain 0/7,962.
      //
      // DO NOT "FIX" THAT BY DERIVING A DOMAIN FROM contacts.website.
      //
      // It looks like the marketplace contract gap fixed in the same session
      // (five args read at the top level that live under metadata/urls), and it
      // is not. It was measured, and restoring it is DESTRUCTIVE:
      //
      //   * 4,709 of 7,962 staging rows do carry a real URL, and probing 40 of
      //     them showed 31 whose domain exists on a live venue and 23 whose best
      //     score improves — so the signal is genuinely "available".
      //   * but the RPC scores every hit `domain_proximity` at a FLAT 0.950,
      //     and venue autoMerge is 0.90. Those 40 rows produced 213 candidates,
      //     every single one above the auto-merge bar.
      //   * and venues.website_domain is frequently NOT the venue's own domain:
      //     facebook.com is on 554 live venues, tinyurl.com 369,
      //     display-magazin.ch 311, misterbandb.com 311, instagram.com 136.
      //     3,037 live venues share a domain with at least one other venue.
      //
      // So the arm would propose auto-merging 554 unrelated venues whose only
      // commonality is having a Facebook page. The single protection is
      // geoGuard(250), and 2,665 live venues sit on 908 SHARED coordinate points
      // because a missing geocode falls back to a city centroid — so the guard
      // is porous in exactly the case that matters.
      //
      // That veto now exists in SQL (dedup_domain_is_identity, migration
      // 99991797690243): listing/social hosts and domains held by more than one
      // live venue no longer match. The flat 0.95 score is still above the
      // 0.90 auto-merge bar, so wiring a domain in here still needs a score
      // below 0.90 FIRST —
      // the same reasoning that pins p_city's text match at 0.88. Phone and
      // email are a different story: they are absent from venue staging
      // entirely, so there is nothing to recover, which is honest absence
      // rather than a contract gap.
      const args: Record<string, unknown> = {
        p_name: String(n.name ?? ''),
        p_phone_e164: (c.phone_e164 as string) ?? null,
        p_email: (c.email_lower as string) ?? null,
        p_website_domain: (c.website_domain as string) ?? null,
        p_lat: loc.lat ?? null,
        p_lng: loc.lng ?? null,
        p_city_id: null,
        // Both RPCs take p_address; only the venue one takes p_city/p_country.
        p_address: (loc.address as string) ?? (n.address as string) ?? null,
        p_limit: 10,
      }
      if (isHotel) {
        args.p_platform_ids = (n.platform_ids as Record<string, unknown>) ?? {}
        args.p_booking_url = (n.booking_url as string) ?? null
      } else {
        // NOT set for hotels: find_hotel_duplicate_candidates has no p_city or
        // p_country parameter, and PostgREST resolves overloads BY ARGUMENT NAME —
        // an unknown name is a silent PGRST202 404, not a rejected extra field, so
        // hotel dedup would stop finding candidates entirely.
        args.p_city = (loc.city as string) ?? (n.city as string) ?? null
        // country_code first (the resolver takes ISO2 or a full name, verified on
        // prod: 'DE'→DE, 'Germany'→DE, and 'MA'+Agawam→NULL rather than Morocco).
        args.p_country =
          (loc.country_code as string) ?? (loc.country as string) ?? (n.country as string) ?? null
      }
      return args
    }
    case 'country': {
      const code = (n.code ?? meta.code ?? meta.cca2 ?? meta.iso_a2) as string | null
      return { p_name: String(n.name ?? ''), p_code: code ?? null, p_limit: 5 }
    }
    case 'marketplace': {
      // FIVE of the six identity args were reaching the RPC as NULL, because
      // pipeline-normalize emits them under `metadata` / `urls` / camelCase
      // while this read them at top level. Measured on prod 2026-09-10 across
      // the 708 marketplace rows stuck at dedup_status='merge_candidate':
      //   source_entity_id  top-level 0/708   — it is `sourceId`
      //   merchant_domain   top-level 0/708   — 708 in metadata
      //   brand             top-level 0/708   — 708 in metadata
      //   external_url      top-level 0/708   — 708 carry a `urls` array
      //   source_slug       top-level 0/708   — it is `sourceName`
      //
      // find_marketplace_duplicate_candidates therefore received only p_title,
      // which kills four of its five branches (source_entity_id → external_url
      // → domain+title → brand+title) and leaves the title-trigram fallback.
      // Everything then fell through to the semantic standalone-review path,
      // which is why all 708 carry a CONSTANT fused score of 0.919 — that is
      // the standalone-review value, not a similarity measure (marketplace has
      // confirmWeight 0.05, so cosine barely moves the fused score at all).
      //
      // Same call, same rows, measured with the args restored:
      //   "A Single Man"          title_trigram 0.75  → despaced_exact 0.95
      //   "Upgraded Icy Silk …"   title_trigram 0.606 → domain_title   0.923
      //   "Fourteen Poems: …"     NO CANDIDATES       → domain_title   0.911 ×2
      // With autoMerge 0.92 the first two now resolve deterministically, while
      // the ambiguous periodical correctly stays a review item.
      //
      // `pick` uses truthiness, NOT ??: pipeline-normalize emits absent fields
      // as EMPTY STRINGS rather than omitting them, so `a ?? b` returns '' and
      // the fallback never fires — the same trap the news validator documents.
      const pick = (...vals: unknown[]): string | null => {
        for (const v of vals) if (typeof v === 'string' && v.trim()) return v
        return null
      }
      const urls = Array.isArray(n.urls) ? (n.urls as unknown[]) : []
      return {
        p_title: String(n.title ?? n.name ?? ''),
        p_source_slug: pick(n.source_slug, n.source_type, meta.source_slug, n.sourceName),
        p_source_entity_id: pick(n.source_entity_id, n.sourceId, meta.source_entity_id),
        p_merchant_domain: pick(n.merchant_domain, meta.merchant_domain, meta.shop_domain),
        p_external_url: pick(n.external_url, n.url, urls[0]),
        p_brand: pick(n.brand, meta.brand, meta.brand_name),
        p_limit: 10,
      }
    }
    case 'organization':
      return {
        p_name: String(n.name ?? n.title ?? ''),
        p_website_domain: (c.website_domain as string) ?? (n.website_domain as string) ?? null,
        p_limit: 10,
      }
    default:
      return null
  }
}

/** City needs its country_id resolved before calling the deterministic RPC. */
async function buildCityArgs(
  supabase: ReturnType<typeof getServiceClient>,
  n: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const loc = (n.location ?? {}) as Record<string, unknown>
  const meta = (n.metadata ?? {}) as Record<string, unknown>
  const countryCode = (loc.country_code ?? meta.country_code ?? meta.countryCode ?? meta.cca2) as string | null
  const countryName = (loc.country ?? meta.country) as string | null
  let countryId: string | null = null
  if (countryCode) {
    const { data } = await supabase.from('countries')
      .select('id').eq('code', String(countryCode).toUpperCase())
      .is('duplicate_of_id', null).limit(1).maybeSingle()
    countryId = (data as { id: string } | null)?.id ?? null
  }
  if (!countryId && countryName) {
    const { data } = await supabase.from('countries')
      .select('id').ilike('name', String(countryName).trim())
      .is('duplicate_of_id', null).limit(1).maybeSingle()
    countryId = (data as { id: string } | null)?.id ?? null
  }
  return {
    p_name: String(n.name ?? ''),
    p_country_id: countryId,
    p_lat: loc.lat ?? null,
    p_lng: loc.lng ?? null,
    p_limit: 5,
  }
}

/** Embed the staging item with bge-m3 (same space as stored vectors). Circuit-broken
 *  through the invocation's shared 'cf.embed.dedup' batch checker. */
async function embedStagingItem(
  breaker: BatchCircuitChecker,
  n: Record<string, unknown>,
): Promise<number[] | null> {
  if (!CF_ACCOUNT_ID || !CF_API_TOKEN) return null
  const text = composeStagingEmbedText(n)
  if (!text) return null
  try {
    return await breaker.run(async () => {
      const res = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/ai/run/${EMBED_MODEL}`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${CF_API_TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: [text] }),
        },
      )
      if (!res.ok) throw new Error(`CF embed ${res.status}: ${(await res.text()).slice(0, 200)}`)
      const j = await res.json()
      const vec = j?.result?.data?.[0]
      if (!Array.isArray(vec)) throw new Error('CF embed: no vector in response')
      return vec as number[]
    })
  } catch (e) {
    if (!(e instanceof CircuitOpenError)) console.error('dedup embed:', (e as Error).message)
    return null
  }
}

Deno.serve(withErrorReporting('pipeline-deduplicate', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const _auth = await requireInternalOrAdmin(req, getServiceClient()); if (_auth instanceof Response) return _auth
  const supabase = getServiceClient()

  try {
    const body = await req.json().catch(() => ({}))
    let cohort: ReturnType<typeof parseIngestionCohort>
    try { cohort = parseIngestionCohort(body) } catch { return errorResponse('invalid_ingestion_cohort', 400, req) }
    const pipelineRunId = body.pipeline_run_id as string
    const batchSize = body.batch_size || 50
    const dryRun = body.dry_run || false
    const filterEntityType = body.entityType as string | undefined
    const filterTargetTable = body.targetTable as string | undefined
    // Per-run cap on embeddings (bge-m3 is cheap; circuit breaker bounds outages).
    const embedCap = Math.max(0, body.embed_cap ?? batchSize)

    let query = supabase
      .from('ingestion_staging')
      .select('id, source_name, normalized_data, entity_type, target_table, source_entity_id, dedup_details, review_status')
      .eq('ai_validation_status', 'approved')
      .eq('dedup_status', 'pending')
      .eq('disposition', 'pending')
      .order('created_at', { ascending: true })
      .limit(batchSize)

    if (pipelineRunId) query = query.eq('pipeline_run_id', pipelineRunId)
    if (filterEntityType) query = query.eq('entity_type', filterEntityType)
    // See pipeline-validate: entity_type is nullable and unnormalized, so an
    // entityType filter silently skips whole cohorts. The dispatch below keys on
    // item.target_table anyway (`const table = item.target_table`) — only the
    // selector was blind.
    if (filterTargetTable) query = query.eq('target_table', filterTargetTable)

    if (cohort) query = query.in('id', cohort.ids).eq('target_table', cohort.targetTable).in('disposition', ['pending', 'approved'])

    const { data: items, error } = await query
    if (error) return errorResponse(`load: ${error.message}`, 500, req)
    if (!items || items.length === 0) {
      return jsonResponse({ success: true, items: 0, message: 'nothing to dedup' }, 200, req)
    }

    let unique = 0, duplicates = 0, flagged = 0
    let circuitTripped = 0, hardFailures = 0, embedded = 0
    const loadBernReceipt = createBernIcalLoader()

    // One batch circuit checker per breaker key per invocation. The per-item
    // checkCircuit SELECT + recordSuccess UPDATE pair (2-3 breaker round-trips
    // per item across the deterministic/semantic/embed calls) collapses to one
    // closed-state read per key + one flush after the loop. Breaker key names,
    // half-open probing and per-call failure recording are unchanged — see
    // createBatchCircuitChecker in _shared/circuit-breaker.ts.
    const breakers = new Map<string, BatchCircuitChecker>()
    const breakerFor = (api: string): BatchCircuitChecker => {
      let b = breakers.get(api)
      if (!b) { b = createBatchCircuitChecker(supabase, api); breakers.set(api, b) }
      return b
    }

    for (const item of items) {
      const n = (item.normalized_data ?? {}) as Record<string, unknown>
      const table = item.target_table
      const baseType = resolveDedupEntityType(item)

      let circuitOpenForThisItem = false
      let raws: RawCandidate[] = []
      let semanticCosine = 0

      // ---- Legacy fallback: unrecognized table with a name → exact name match.
      if (baseType === 'unknown') {
        if (table && n.name) {
          const name = String(n.name).trim().toLowerCase()
          const { data: existing } = await supabase.from(table)
            .select('id, name').ilike('name', name).limit(1)
          if (existing && existing.length) {
            raws.push({ entity_id: existing[0].id, match_type: 'name_exact_legacy', score: 1.0 })
          }
        }
        await persistVerdict(supabase, {
          item, table, entityType: (item.entity_type ?? 'unknown'),
          verdict: decideCandidate(
            { entityType: 'venue', candidateRpc: null, idField: 'id',
              semantic: { enabled: false, minCosine: 1, confirmWeight: 0, standaloneReviewCosine: 1 },
              thresholds: { autoMerge: 0.90, review: 0.75 }, guards: [] },
            raws, {},
          ),
          pipelineRunId, dryRun, semanticCosine: 0,
          counters: { onUnique: () => unique++, onDup: () => duplicates++, onFlag: () => flagged++, onHardFail: () => hardFailures++ },
        })
        continue
      }

      const isHotel = baseType === 'venue' && !!n.accommodation_type
      const effType: EntityType = isHotel ? 'hotel' : baseType
      const cfg = DEDUP_REGISTRY[effType]
      // search_documents stores hotels under 'venue'.
      const semType = effType === 'hotel' ? 'venue' : effType
      const loc = (n.location ?? {}) as Record<string, unknown>
      const lat = (loc.lat ?? n.latitude ?? null) as number | null
      const lng = (loc.lng ?? n.longitude ?? null) as number | null
      const guardCtx: GuardContext = {
        itemCountry: ((loc.country ?? n.country ?? (n.metadata as Record<string, unknown> | undefined)?.country) as string | null) ?? null,
        itemBookIdentity: effType === 'marketplace' ? bookIdentity(n) : null,
        itemCategory: effType === 'venue' ? ((n.category as string | null) ?? null) : null,
      }

      try {
        // ---- News: fingerprint > url short-circuit (kept ahead of the generic path).
        if (baseType === 'news') {
          const rssIdentity = rssNewsIdentity(item.source_name, item.source_entity_id, n)
          const title = rssIdentity?.title ?? String(n.title ?? '').trim()
          const url = rssIdentity?.url ?? (n.url as string) ?? null
          const sourceId = rssIdentity?.sourceId ?? (n.source_id as string) ?? null
          const publishedAt = rssIdentity ? rssIdentity.publishedAt : (n.published_at as string) ?? new Date().toISOString()

          // RSS exact URL identity is independent of the fingerprint audit.
          // Do not manufacture a publication date or use a title fingerprint
          // to select a different episode if its exact URL has no match.
          const fpRes = !rssIdentity || publishedAt ? await supabase.rpc('news_compute_fingerprint', {
            p_title: title, p_published_at: publishedAt, p_source_id: sourceId, p_url: url,
          }) : null
          const fp = (fpRes?.data as string | null) ?? null

          let nsMatchId: string | null = null
          let nsStrategy: 'fingerprint' | 'url' | 'unique' = 'unique'
          let nsScore = 0
          if (rssIdentity) {
            const { data, error } = await supabase.from('news_articles')
              .select('id,url,source_id,duplicate_of_id,archived_at')
              .eq('url', rssIdentity.url).eq('source_id', rssIdentity.sourceId)
              .is('duplicate_of_id', null).is('archived_at', null).limit(2)
            if (error || !data) {
              console.error(`dedup-rss-source-identity ${item.id}:`, error?.message ?? 'no rows')
              hardFailures++
              continue
            }
            const match = rssCanonicalMatch(rssIdentity, data)
            if (match.ambiguous) {
              console.error(`dedup-rss-source-identity ${item.id}: ambiguous canonical receipt`)
              hardFailures++
              continue
            }
            if (match.id) { nsMatchId = match.id; nsScore = 0.98; nsStrategy = 'url' }
          } else {
            // Legacy non-RSS shape retains its established matching order.
            if (fp) {
              const { data: ex } = await supabase.from('news_articles').select('id').eq('fingerprint', fp).limit(1).maybeSingle()
              if (ex) { nsMatchId = ex.id; nsScore = 1.0; nsStrategy = 'fingerprint' }
            }
            if (!nsMatchId && url) {
              const { data: ex } = await supabase.from('news_articles').select('id').eq('url', url).limit(1).maybeSingle()
              if (ex) { nsMatchId = ex.id; nsScore = 0.98; nsStrategy = 'url' }
            }
          }
          // This is a normal duplicate identity verdict, not a review approval
          // or skip. News still needs the ordinary relevance/quality gate.
          if (nsMatchId) raws.push({ entity_id: nsMatchId, match_type: rssIdentity ? 'rss_source_url_exact' : nsStrategy, score: nsScore })

          const { error: auditErr } = await supabase.from('news_dedup_audit').insert({
            staging_id: item.id, pipeline_run_id: pipelineRunId ?? null, source_id: sourceId,
            candidate_url: url, candidate_title: title.slice(0, 500), candidate_published_at: publishedAt,
            candidate_fingerprint: fp, match_strategy: nsStrategy, match_score: nsScore,
            match_decision: nsMatchId ? (nsScore >= cfg.thresholds.autoMerge ? 'duplicate' : 'merge_candidate') : 'unique',
            matched_article_id: nsMatchId, details: { match_type: nsStrategy },
          })
          if (auditErr) console.error(`news_dedup_audit ${item.id}:`, auditErr.message)
        }

        // ---- Deterministic blocker RPC.
        if (cfg.candidateRpc) {
          const args = baseType === 'city' ? await buildCityArgs(supabase, n) : buildDetArgs(effType, n, isHotel)
          if (args) {
            const connection = Deno.env.get('SUPABASE_DB_URL')
            const r = item.source_name === 'gayout' && effType === 'organization' && connection
              ? { data: await findGayOutOrganizationCandidates(connection, args), error: null, circuitOpen: false }
              : await rpcWithBatchBreaker<Array<Record<string, unknown>>>(
                supabase, breakerFor(`rpc.${cfg.candidateRpc}`), cfg.candidateRpc, args,
              )
            requireGayOutCandidateSearch(item.source_name, r.error, r.circuitOpen, 'deterministic')
            if (r.circuitOpen) { circuitOpenForThisItem = true; circuitTripped++ }
            else if (r.error) {
              // A failed deterministic search (e.g. a statement timeout) proves
              // nothing about uniqueness: classifying on the semantic signal
              // alone can commit a listing whose URL or source id already
              // exists. Leave the item pending for the next run.
              console.error(`dedup-${effType} ${item.id}:`, r.error.message)
              hardFailures++
              continue
            } else if (r.data) {
              for (const c of r.data) {
                const id = (c[cfg.idField] ?? c.venue_id ?? c.event_id ?? c.id) as string | undefined
                if (!id) continue
                raws.push({
                  entity_id: id,
                  match_type: String(c.match_type ?? 'unknown'),
                  score: Number(c.score ?? 0),
                  distance_m: (c.distance_m as number | null) ?? null,
                  time_diff_hours: (c.time_diff_hours as number | null) ?? null,
                })
              }
            }
          }
        }

        // ---- Semantic blocker (recall). Skipped on circuit-open / dry-run / cap.
        if (!circuitOpenForThisItem && cfg.semantic.enabled && !dryRun && embedded < embedCap) {
          const cached = ((item.dedup_details as Record<string, unknown> | null)?.embedding as number[] | undefined)
          const vec = Array.isArray(cached) && cached.length > 0
            ? cached
            : await embedStagingItem(breakerFor('cf.embed.dedup'), n)
          if (vec) {
            if (!Array.isArray(cached)) embedded++
            const r = await rpcWithBatchBreaker<SemRow[]>(
              supabase, breakerFor('rpc.find_semantic_duplicate_candidates'), 'find_semantic_duplicate_candidates',
              {
                p_entity_type: semType,
                p_query_vec: `[${vec.join(',')}]`,
                p_min_cosine: cfg.semantic.minCosine,
                p_limit: 10,
                p_lat: lat, p_lng: lng, p_exclude_id: null,
              },
            )
            requireGayOutCandidateSearch(item.source_name, r.error, r.circuitOpen, 'semantic')
            if (r.circuitOpen) circuitTripped++
            else if (r.error) console.error(`dedup-semantic ${item.id}:`, r.error.message)
            else if (r.data) {
              for (const c of r.data) {
                semanticCosine = Math.max(semanticCosine, Number(c.score ?? 0))
                raws.push({
                  entity_id: c.entity_id, match_type: 'semantic', score: Number(c.score ?? 0),
                  distance_m: (c.distance_m as number | null) ?? null, country: c.country ?? null,
                })
              }
            }
            // Cache the vector so a retry (e.g. after circuit-open) doesn't re-embed.
            if (!Array.isArray(cached) && !dryRun) {
              await supabase.from('ingestion_staging').update({
                dedup_details: { ...((item.dedup_details as Record<string, unknown> | null) ?? {}), embedding: vec },
              }).eq('id', item.id)
            }
          }
        }
      } catch (e) {
        // A failed search cannot establish uniqueness for a GayOut item.
        if (item.source_name === 'gayout') throw e
        if (e instanceof CircuitOpenError) { circuitOpenForThisItem = true; circuitTripped++ }
        else { console.error(`dedup unexpected ${item.id}:`, (e as Error).message); hardFailures++ }
      }

      // Circuit open ⇒ leave pending for a later retry.
      if (circuitOpenForThisItem) {
        await supabase.from('ingestion_events').insert({
          staging_id: item.id, stage: 'deduplicate', new_status: 'pending',
          actor: 'pipeline-deduplicate', payload: { skipped: true, reason: 'circuit_open' },
        })
        continue
      }

      if (effType === 'marketplace' && raws.length) {
        // A failed read leaves the item pending: an unchecked match would let
        // commit write this product over another one.
        const ids = [...new Set(raws.map(c => c.entity_id))].slice(0, 50)
        const { data, error } = await supabase.rpc('marketplace_match_verdicts', {
          p_staging_id: item.id, p_listing_ids: ids,
        })
        if (error || !data) {
          console.error(`dedup-product-identity ${item.id}:`, error?.message ?? 'no rows')
          hardFailures++
          continue
        }
        raws = applyProductVerdicts(raws, new Map(
          (data as Array<{ listing_id: string; verdict: string }>).map(r => [r.listing_id, r.verdict])))
      }

      if (guardCtx.itemBookIdentity && raws.length) {
        // Hydrate deterministic AND semantic candidates so a semantic signal
        // cannot reintroduce a conflicting volume rejected by the title blocker.
        // Read errors leave staging pending; never classify unchecked books.
        const ids = [...new Set(raws.map(c => c.entity_id))]
        const { data, error } = await supabase.from('marketplace_listings')
          .select('id,title,attributes').in('id', ids)
        if (error || !data || ids.some(id => !data.some(row => row.id === id))) {
          console.error(`dedup-book-editions ${item.id}:`, error?.message ?? 'Candidate disappeared during edition check')
          hardFailures++
          continue
        }
        for (const candidate of raws) {
          const row = data.find(row => row.id === candidate.entity_id)!
          candidate.bookIdentity = bookIdentity(row, true)
        }
      }

      if (effType === 'venue' && raws.length) {
        // Candidate categories feed the cruising-boundary cap. A failed read
        // leaves the item pending: an unchecked match must not auto-merge.
        const ids = [...new Set(raws.map(c => c.entity_id))]
        const { data, error } = await supabase.from('venues').select('id,category').in('id', ids)
        if (error || !data) {
          console.error(`dedup-venue-category ${item.id}:`, error?.message ?? 'no rows')
          hardFailures++
          continue
        }
        for (const candidate of raws) {
          candidate.category = data.find(row => row.id === candidate.entity_id)?.category ?? null
        }
      }

      if (effType === 'event' && item.source_name && item.source_entity_id && raws.length) {
        // The semantic blocker has no time_diff_hours. Hydrate only candidates
        // without deterministic evidence, preserving existing precision paths.
        const ids = semanticOnlyEventIds(raws)
        if (ids.length) {
          const [events, receipts] = await Promise.all([
            supabase.from('events').select('id,title,start_date,end_date,date_status,event_type,festival_id,parent_event_id,field_provenance').in('id', ids),
            supabase.from('event_sources').select('event_id,source_entity_id,source_url').eq('source_slug', item.source_name).in('event_id', ids),
          ])
          if (events.error || receipts.error || !events.data || !receipts.data || ids.some(id => !events.data.some(row => row.id === id))) {
            console.error(`dedup-event-occurrences ${item.id}:`, events.error?.message ?? receipts.error?.message ?? 'Candidate disappeared during occurrence check')
            hardFailures++
            continue
          }
          raws = applySemanticEventTimeGaps(raws, n, item.source_entity_id, events.data, receipts.data)
          raws = await applyBernIcalTimeGaps(raws, n, item.source_name, item.source_entity_id, events.data, receipts.data, loadBernReceipt)
        }
      }

      const verdict = decideCandidate(cfg, raws, guardCtx)

      await persistVerdict(supabase, {
        item, table, entityType: effType, verdict, pipelineRunId, dryRun, semanticCosine,
        isVenue: effType === 'venue' || effType === 'hotel',
        counters: { onUnique: () => unique++, onDup: () => duplicates++, onFlag: () => flagged++, onHardFail: () => hardFailures++ },
      })
    }

    // Flush buffered breaker success bookkeeping (one write pair per key).
    for (const b of breakers.values()) await b.flush()

    // `success` must reflect whether anything was PERSISTED, not whether the
    // handler reached the end. The counters are incremented at CLASSIFICATION
    // time (persistVerdict calls onUnique/onDup/onFlag before its first write,
    // then returns early via onHardFail), so a run in which every write failed
    // still reported success:true with unique:100 — and because
    // admin_automation_run_begin files an HTTP 200 as a success,
    // consecutive_failures stayed 0 and auto_pause_threshold could never fire.
    // That is how news dedup failed 23514 on every item for months in silence.
    //
    // It must be a non-2xx STATUS, not merely `success:false` in the body:
    // admin_automation_reap_runs classifies a run by
    // `status_code >= 400 OR error_msg IS NOT NULL` and never parses the body,
    // so a 200 carrying success:false still counts as a successful run and
    // still resets consecutive_failures.
    const allFailed = items.length > 0 && hardFailures >= items.length
    return jsonResponse({
      success: !allFailed,
      ...(allFailed ? { error: `every item failed to persist (${hardFailures}/${items.length}) — see logs for the write error` } : {}),
      items: unique + flagged,
      items_total: items.length,
      items_processed: unique + duplicates + flagged,
      items_succeeded: Math.max(0, (unique + duplicates + flagged) - hardFailures),
      items_failed: hardFailures,
      unique, duplicates, merge_candidates: flagged,
      circuit_tripped: circuitTripped,
      embedded,
      dry_run: dryRun,
    }, allFailed ? 500 : 200, req)
  } catch (error) {
    console.error('pipeline-deduplicate:', error)
    await logPipelineError(supabase, 'pipeline-deduplicate', error, { severity: 'fatal' })
    return errorResponse((error as Error).message, 500, req)
  }
}))

// ── Persistence (unchanged semantics; shared by the generic + legacy paths) ──

interface PersistArgs {
  item: { id: string; dedup_details?: unknown; review_status?: string | null }
  table: string | null | undefined
  entityType: string
  verdict: ReturnType<typeof decideCandidate>
  pipelineRunId: string
  dryRun: boolean
  semanticCosine: number
  isVenue?: boolean
  counters: { onUnique: () => void; onDup: () => void; onFlag: () => void; onHardFail: () => void }
}

// Translate internal matching branches to persisted entity identities.
async function persistVerdict(supabase: ReturnType<typeof getServiceClient>, a: PersistArgs): Promise<void> {
  const { item, table, entityType, verdict, pipelineRunId, dryRun, semanticCosine, counters } = a
  const decisionEntityType = dedupDecisionEntityType(entityType, table)
  if (verdict.decision === 'duplicate') counters.onDup()
  else if (verdict.decision === 'merge_candidate') counters.onFlag()
  else counters.onUnique()

  if (dryRun) return

  const matchId = verdict.matchId
  // An approval made before dedup ran (a human, or review_autonomy) must
  // survive it. Writing 'auto' here handed the row back to pipeline-review-gate,
  // which re-parked it at its validate confidence (0.5) as `low_confidence`:
  // measured 2026-12-25, a lavenderatlas event a human approved on 12-20 and a
  // gay-ch venue approved by review_autonomy both sat in the inbox again. A
  // merge candidate is a new question and still goes to a human.
  const baseReviewStatus = verdict.decision === 'merge_candidate' ? 'pending_review'
    : item.review_status === 'approved' ? 'approved' : 'auto'
  const reviewStatus = verdict.matchType === 'rss_source_url_exact' ? rssMatchedReviewStatus(item.review_status) : baseReviewStatus

  const { error: decisionErr } = await supabase.rpc('record_dedup_decision', {
    p_entity_type: decisionEntityType,
    p_staging_id: item.id,
    p_pipeline_run_id: pipelineRunId ?? null,
    p_match_id: matchId,
    p_match_method: verdict.matchType || 'none',
    p_confidence: verdict.score,
    p_decision: verdict.decision,
    p_action: verdict.action,
    p_rules: { signals: verdict.signals, guards_fired: verdict.guardsFired, semantic_cosine: semanticCosine },
    p_decided_by: 'pipeline-deduplicate',
  })
  if (decisionErr) { console.error(`record_dedup_decision ${item.id}:`, decisionErr.message); counters.onHardFail(); return }

  const existingDetails = (item.dedup_details as Record<string, unknown> | null) ?? {}
  const { error: updErr } = await supabase.from('ingestion_staging').update({
    dedup_status: verdict.decision,
    dedup_match_id: matchId,
    dedup_match_table: table ?? null,
    dedup_match_score: verdict.score,
    dedup_details: {
      ...existingDetails,
      match_type: verdict.matchType,
      fused_score: verdict.score,
      semantic_cosine: semanticCosine,
      signals: verdict.signals,
      guards_fired: verdict.guardsFired,
    },
    disposition: 'pending',
    review_status: reviewStatus,
    updated_at: new Date().toISOString(),
  }).eq('id', item.id)
  if (updErr) { console.error(`staging update ${item.id}:`, updErr.message); counters.onHardFail(); return }

  if (verdict.decision === 'merge_candidate') {
    const { error: rqErr } = await supabase.from('review_queue').insert({
      entity_type: 'ingestion_staging', entity_id: item.id, review_type: 'merge_candidate', status: 'pending',
      details: { target_table: table, match_id: matchId, match_type: verdict.matchType, score: verdict.score, signals: verdict.signals, guards_fired: verdict.guardsFired },
    })
    if (rqErr) {
      // Human review backlog must stay visible — roll back so the next run retries.
      console.error(`review_queue insert ${item.id}:`, rqErr.message)
      await supabase.from('ingestion_staging').update({
        dedup_status: 'pending', error_message: `review_queue insert failed: ${rqErr.message}`, updated_at: new Date().toISOString(),
      }).eq('id', item.id)
      counters.onHardFail()
      return
    }
  }

  await supabase.from('ingestion_events').insert({
    staging_id: item.id,
    venue_id: a.isVenue ? matchId : null,
    stage: 'deduplicate',
    new_status: verdict.decision,
    actor: 'pipeline-deduplicate',
    payload: { target_table: table, match_id: matchId, match_score: verdict.score, match_type: verdict.matchType, signals: verdict.signals, guards_fired: verdict.guardsFired },
  })
}
