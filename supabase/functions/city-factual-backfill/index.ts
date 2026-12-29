// city-factual-backfill — free structured enrichment for cities.
//
// Two phases, selected by body.phase:
//
//   'link' (default) — per city: resolve/reuse a Wikidata QID, then read every
//     group-A field out of the ONE wbgetentities response (population, area,
//     elevation, inception, website, postal codes, area codes, sister cities,
//     official language, Köppen climate, industry) plus the
//     English Wikipedia extract/image/coords via the cached sitelink title.
//
//   'sparql' — batched reverse lookups a claim read cannot answer: airports
//     serving the city (P931 + P238), universities located in it, and the
//     capital role (P1376, classified into national vs first-level-regional).
//     WDQS is
//     slow and flaky (measured HTTP 500 at 60s on transitive queries, and a 502
//     under load), so it has its own circuit breaker and never runs inside the
//     per-city loop.
//
// Fills EMPTY columns only. The single exception is documented at applyRankFix.
//
// Auth: X-Webhook-Secret (cron) or admin/service-role.
// Body: { phase?, batch_limit?, dry_run?, city_ids?, scope? }

import { getCorsHeaders, getServiceClient, requireInternalOrAdmin, jsonResponse } from '../_shared/supabase-client.ts'
import { createCitySearchResolver, type CityCandidateEntity } from '../_shared/city-wikidata-match.ts'
import { hasValidWebhookSecret } from '../_shared/webhook-auth.ts'
import { safeErrCode } from '../_shared/safe-error.ts'
import { withCircuitBreaker, CircuitOpenError } from '../_shared/circuit-breaker.ts'
import { cityNameCandidates } from '../_shared/city-name-normalize.ts'
import { plausibleCityScalar } from '../_shared/city-scalar-bounds.ts'
import { cityPostalEvidence } from '../_shared/city-postal-evidence.ts'
import { cityClassVerdict, cityCoordVerdict, isCityRefreshScope } from '../_shared/city-class-guard.ts'
import { resolveCityWikiSource } from '../_shared/city-wiki-source.ts'
import { countryLanguageCodes } from '../_shared/language-codes.ts'
import { applyCityFactualPatch, type CityLocalityProposal } from './write.ts'
import { readWikidataJson, WikidataReadError } from './wikidata.ts'
import {
  airportQuery, applyLabels, bestStatement, capitalQuery, parseCityFacts, parseCityNames, parseCityNativeName, pickAirports,
  pickCapitals, pickUniversities, resolveLabels, sparqlUrl, universityQuery,
  CITY_NAME_LANGS, CITY_NAME_SITES,
  type AirportPick, type CapitalPick, type Claims, type CityNameAlias, type CityWdFacts,
  type Json, type SparqlBinding, type WdAliases, type WdLabels, type WdSitelinks,
} from '../_shared/wikidata-city.ts'

// Reported in every response. A deploy can store new source while the
// runtime keeps serving an older bundle (seen 2026-10-07: v214 held the
// name_local code and answered in the old shape), so the only proof a change
// is live is the response itself. Bump this when the link/sparql output changes.
const FN_REVISION = '2026-12-28.argentina-city-postal-evidence'

const DEFAULT_BATCH_LIMIT = 40
// 300 is the repo-wide ceiling for city writes: one cities UPDATE fans out
// through trg_sync_geo_spine into geo_places + a ~40-column geo_city_profiles
// upsert and a search_documents delete+insert (HNSW index maintenance).
const MAX_BATCH_LIMIT = 300
const SPARQL_CHUNK = 12
const MAX_LINK_ATTEMPTS = 3
const STEP = 'city-factual-backfill'
const WP_UA = 'QueerGuideBot/1.0 (https://queer.guide; contact@queer.guide)'
const FETCH_TIMEOUT = 10_000
const SPARQL_TIMEOUT = 45_000

// The Supabase client's generated types are not available to edge functions.
// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

// ------------------------------------------------------------------ fetch

async function fetchJson(url: string, timeout = FETCH_TIMEOUT, accept = 'application/json'): Promise<Json | null> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeout)
  try {
    const r = await fetch(url, { headers: { 'User-Agent': WP_UA, Accept: accept }, signal: ctl.signal })
    if (!r.ok) return null
    return await r.json() as Json
  } catch { return null } finally { clearTimeout(t) }
}

const wdFetch = async (url: string): Promise<Json> => {
  const response = await fetchWbEntities(url)
  const entities = response.ok ? response.data.entities : null
  const requested = new URL(url).searchParams.get('ids')?.split('|') ?? []
  if (!response.ok || response.data.error || !entities || typeof entities !== 'object' || Array.isArray(entities) || requested.some(q => !(q in entities))) {
    throw new Error('wikidata_entity_lookup_unavailable')
  }
  return response.data
}

// Codes this function throws itself and is willing to expose. Anything else
// reaching a catch is either a driver/DB message (the cities UPDATE below
// rethrows a Postgres error) or a runtime fault whose text can carry schema
// names — neither belongs in an HTTP body (CWE-209). `wdqs_request_failed` must
// survive verbatim: the operator driver matches /wdqs|sparql|timeout|fetch/ on
// it to decide whether a batch failure is a degraded upstream (back off) or a
// real bug (stop the sweep).
const SAFE_ERROR_CODES = new Set(['wdqs_request_failed'])

const errCode = (e: unknown) => safeErrCode(e, SAFE_ERROR_CODES, STEP)

interface WpSummary { extract?: string; thumbnail?: string; lat?: number; lon?: number }

async function fetchWikipediaSummary(title: string): Promise<WpSummary | null> {
  const d = await fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`)
  if (!d || d.type === 'disambiguation') return null
  const thumb = d.thumbnail as { source?: string } | undefined
  const coords = d.coordinates as { lat?: number; lon?: number } | undefined
  return {
    extract: typeof d.extract === 'string' ? d.extract : undefined,
    thumbnail: thumb?.source,
    lat: coords?.lat,
    lon: coords?.lon,
  }
}

/** Full plaintext intro — richer than the REST summary. */
async function fetchWikipediaExtract(title: string): Promise<string | null> {
  const d = await fetchJson(
    `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1` +
    `&redirects=1&format=json&titles=${encodeURIComponent(title)}`,
  )
  const pages = (d?.query as { pages?: Record<string, { extract?: string }> } | undefined)?.pages
  for (const k of Object.keys(pages ?? {})) {
    const ex = pages![k]?.extract
    if (typeof ex === 'string' && ex.trim().length > 80) return ex.slice(0, 1200)
  }
  return null
}

/**
 * One request, and since 2026-08-25 it also carries the NAMES.
 *
 * `props` gained `labels|aliases` and `sitefilter` widened from enwiki to the
 * harvest languages. That is a query-string change with no extra round trip and
 * no new rate-limit exposure -- the response was already being fetched for
 * claims and the enwiki title. It is what fills `city_aliases`, and
 * `city_aliases` is what lets `city_resolve_or_create` know that Kapstadt is
 * Cape Town before a second row gets created.
 */
// A failed wbgetentities request is NOT evidence the entity is missing. Before
// 2026-10-07 fetchEntity returned null for a 429 exactly as for a deleted item,
// and the caller then called bumpMiss: three throttled requests were enough to
// stamp a city `data_unavailable` and drop it from every future sweep. A
// parallel name_local backfill measured the rate at ~1 in 3 requests (12-14 of
// 40 per batch reported "entity missing" for Zagreb, Winterthur, Bamako). The
// damage was contained only because bumpMiss is a no-op on already-resolved
// rows. So: retry 429/5xx/network with backoff, and report what is left as
// 'transient', which the caller must never count as an attempt.
async function fetchWbEntities(url: string): Promise<{ ok: true; data: Json } | { ok: false }> {
  return { ok: true, data: await readWikidataJson(url, WP_UA) }
}

async function fetchEntity(qid: string, extraLangs: readonly string[] = []): Promise<
  { claims: Claims; enwikiTitle?: string; names: CityNameAlias[]; labels?: WdLabels } | null | 'transient'
> {
  // extraLangs: the row's country languages, so the label fallback of
  // parseCityNativeName can read e.g. a Czech or Swedish label. Same request,
  // longer query string.
  const langs = [...new Set([...CITY_NAME_LANGS, ...extraLangs])]
  const res = await fetchWbEntities(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(qid)}` +
    `&props=claims|sitelinks|labels|aliases` +
    `&languages=${langs.join('|')}` +
    `&sitefilter=${['enwiki', ...CITY_NAME_SITES].join('|')}&format=json`,
  )
  if (!res.ok) return 'transient'
  const ent = ((res.data as { entities?: unknown })?.entities as Record<string, {
    claims?: Claims
    labels?: WdLabels
    aliases?: WdAliases
    sitelinks?: WdSitelinks
    missing?: string
  }> | undefined)?.[qid]
  // A 200 with no entity block at all is a malformed answer, not a verdict.
  if (!ent) return 'transient'
  if ('missing' in ent) return null
  return {
    claims: ent.claims ?? {},
    enwikiTitle: ent.sitelinks?.enwiki?.title,
    names: parseCityNames(ent.claims ?? {}, ent.labels, ent.aliases, ent.sitelinks),
    labels: ent.labels,
  }
}

// ------------------------------------------------------------------ state

interface ProvenanceCandidate {
  source: string
  value: unknown
  source_url?: string
  source_identity?: string
  retrieved_at?: string
  source_hash?: string
  language?: string
  confidence?: number
  license?: string
}

type Prov = Record<string, {
  candidates?: ProvenanceCandidate[]
  value?: unknown
  sources?: string[]
  source?: string
  source_url?: string
  source_identity?: string
  retrieved_at?: string
  source_hash?: string
  language?: string
  confidence?: number
  license?: string
  [key: string]: unknown
}>

function dropCandidate(prov: Prov, field: string, source: string) {
  const entry = prov[field]
  if (!entry?.candidates?.some(c => c.source === source)) return
  prov[field] = { ...entry, candidates: entry.candidates.filter(c => c.source !== source) }
}

function addCandidate(
  prov: Prov,
  field: string,
  source: string,
  value: unknown,
  metadata: Omit<ProvenanceCandidate, 'source' | 'value'> = {},
) {
  if (value == null) return
  const entry = prov[field] ?? {}
  const kept = (entry.candidates ?? []).filter(c => c.source !== source)
  kept.push({ source, value, ...metadata })
  prov[field] = { ...entry, candidates: kept }
}

async function sha256Text(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

interface FieldState {
  state: 'pending' | 'resolved' | 'data_unavailable'
  source?: string; attempts?: number; at: string; qid?: string
  /**
   * Findings that belong to the probe rather than to a column. `capital_scope`
   * uses it to record that Wikidata called this city a NATIONAL capital: that is
   * worth keeping visible, but it must never reach `is_capital`, whose source of
   * truth is `countries.capital` and whose single writer stays the repair path.
   */
  detail?: Record<string, unknown>
}
type Status = Record<string, FieldState>

/**
 * Terminal-sentinel bookkeeping, ported from pipeline-enrich-country-stats.
 * After MAX_LINK_ATTEMPTS misses a key flips to 'data_unavailable', which
 * cities_due_for_refresh excludes. That is what stops the ~545-city carousel
 * which re-visited the same unresolvable rows for 36 days.
 */
function bumpMiss(status: Status, key: string, source: string): void {
  if (status[key]?.state === 'resolved') return
  const attempts = (status[key]?.attempts ?? 0) + 1
  status[key] = {
    state: attempts >= MAX_LINK_ATTEMPTS ? 'data_unavailable' : 'pending',
    source, attempts, at: new Date().toISOString(),
  }
}
function markResolved(status: Status, key: string, source: string, qid?: string): void {
  status[key] = { state: 'resolved', source, at: new Date().toISOString(), ...(qid ? { qid } : {}) }
}

/**
 * True when this engine is the only thing that ever wrote the field, so it is
 * safe for the engine to correct it. A field with any other source — or with a
 * value that no longer matches what provenance recorded — has been curated since
 * and must be left alone.
 */
function ourWikidataValue(prov: Prov, field: string, current: unknown): boolean {
  const entry = prov[field]
  if (!entry) return false
  const sources = entry.sources ?? entry.candidates?.map(c => c.source) ?? []
  if (!sources.length || !sources.every(s => s === 'wikidata' || s === 'wikidata.sparql')) return false
  if (current == null) return true
  // `value` is only present after city-corroboration has fused the candidates;
  // on a fresh row the recorded value lives in candidates[]. Checking only
  // `entry.value` made this always false, so the relink repair silently did
  // nothing (Buenos Aires kept the wrong mayor after its QID was corrected).
  const recorded = entry.value !== undefined
    ? entry.value
    : entry.candidates?.find(c => c.source === 'wikidata' || c.source === 'wikidata.sparql')?.value
  if (recorded === undefined) return false
  return JSON.stringify(recorded) === JSON.stringify(current)
}

/**
 * The one sanctioned overwrite of a non-empty column.
 *
 * The old parser read claims[P][0] — array position, not rank — so every
 * population/area/elevation this function ever wrote came from an arbitrary
 * statement (Cape Town got 433,688 instead of the preferred 3,776,313; Paris
 * 2,145,906 instead of 2,103,778). Correct such a value only when provenance
 * proves WE wrote it from Wikidata AND the column still holds exactly that
 * value, i.e. nobody has curated it since. Anything else is left alone.
 */
function applyRankFix(
  field: 'population' | 'area_km2' | 'elevation_m',
  current: number | null | undefined,
  fresh: number | undefined,
  prov: Prov,
  update: Record<string, unknown>,
): boolean {
  if (fresh == null || current == null) return false
  const entry = prov[field]
  const sources = entry?.sources ?? entry?.candidates?.map(c => c.source) ?? []
  if (!sources.length || !sources.every(s => s === 'wikidata')) return false
  if (entry?.value == null || Number(entry.value) !== Number(current)) return false  // human-edited since
  if (Number(current) === Number(fresh)) return false
  update[field] = fresh
  return true
}

// ------------------------------------------------------------------ rows

interface CityRow {
  id: string; name: string; slug: string | null
  updated_at: string; row_version: string
  latitude: number | null; longitude: number | null
  description: string | null; image_url: string | null; curated_image_url: string | null
  population: number | null; area_km2: number | null; elevation_m: number | null
  official_website: string | null
  postal_codes: string[] | null; area_codes: string[] | null; sister_cities: string[] | null
  economy_sectors: string[] | null; universities: string[] | null
  local_language: string | null; climate_type: string | null
  airport_codes: string[] | null; major_airport_code: string | null
  transportation_info: Record<string, unknown> | null
  is_regional_capital: boolean | null; capital_of_region: string | null
  field_provenance: Prov | null; enrichment_status: Status | null
  wikidata_qid: string | null; wikipedia_title: string | null
  country_id: string | null; countries: { code?: string; name?: string; languages?: string[] | null } | null
  name_local: string | null; name_local_lang: string | null
}

/**
 * An array counts as empty when it holds nothing usable, not merely when it has
 * zero length. 236 of the 326 rows with `airport_codes` hold exactly `[null]` —
 * residue from an older import. A plain length check treats those as populated,
 * so they would never be repaired and would keep rendering as a blank chip.
 */
const isEmptyArr = (a: unknown[] | null | undefined) =>
  !a || a.every(v => v == null || String(v).trim() === '')


// ------------------------------------------------------------------ entry

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: getCorsHeaders(req) })

  const supabase = getServiceClient()
  if (!hasValidWebhookSecret(req, 'CITY_QUALITY_WEBHOOK_SECRET')) {
    const auth = await requireInternalOrAdmin(req, supabase)
    if (auth instanceof Response) return auth
  }

  const body = await req.json().catch(() => ({})) as {
    phase?: string; batch_limit?: number; dry_run?: boolean; city_ids?: string[]
    scope?: string; relink?: boolean
  }
  const phase = body.phase === 'sparql' ? 'sparql' : 'link'
  const batchLimit = Math.min(MAX_BATCH_LIMIT, Math.max(1, body.batch_limit ?? DEFAULT_BATCH_LIMIT))
  const dryRun = body.dry_run ?? false
  // The accepted set is the selector's own, via CITY_REFRESH_SCOPES. It was
  // ['content_first','content_only','all'] here, so the two scopes that exist
  // ONLY to be driven by a cron -- 'qid_gap' and 'alias_gap' -- were silently
  // rewritten to 'content_first'. Both crons posted, got a 200 and booked
  // last_run_status='success' while re-working a list another job already
  // works. An unknown scope still falls back rather than 400ing, because the
  // caller is a cron and a typo must not take the sweep down; the drift test is
  // what makes a typo visible.
  const scope = isCityRefreshScope(body.scope) ? body.scope : 'content_first'

  let ids: string[]
  if (body.city_ids?.length) {
    ids = body.city_ids.slice(0, MAX_BATCH_LIMIT)
  } else {
    // The sparql phase can only work on cities that already have a QID, but the
    // selector doesn't know that and interleaves unlinked rows — a batch of 24
    // was yielding 9 usable cities. Over-fetch and let the phase filter.
    const selectLimit = phase === 'sparql' ? Math.min(1000, batchLimit * 4) : batchLimit
    const { data: due, error: dueErr } = await supabase.rpc('cities_due_for_refresh', {
      p_limit: selectLimit, p_scope: scope,
    })
    if (dueErr) return jsonResponse({ error: dueErr.message, success: false }, 500, req)
    ids = ((due ?? []) as { id: string }[]).map(r => r.id)
  }
  if (!ids.length) return jsonResponse({ processed: 0, message: 'nothing due', phase }, 200, req)

  const { data: cities, error } = await supabase.rpc('get_city_factual_snapshots', { p_ids: ids })
  if (error) return jsonResponse({ error: error.message, success: false }, 500, req)
  const rows = (cities ?? []) as unknown as CityRow[]

  return phase === 'sparql'
    ? await runSparqlPhase(supabase, req, rows, dryRun, batchLimit)
    : await runLinkPhase(supabase, req, rows, dryRun, body.relink ?? false, scope)
})

// ------------------------------------------------------------------ phase: link

async function runLinkPhase(
  supabase: Db, req: Request, rows: CityRow[], dryRun: boolean, relink: boolean,
  // Reported back in the run body. The scope this phase actually worked was
  // unobservable from outside, which is why two crons could spend their whole
  // life on the wrong list while reporting success.
  scope: string,
): Promise<Response> {
  // Country/region names remain hints: Djibouti and Singapore may also name
  // real cities. Class, country and coordinates decide whether a match exists.
  const knownPlaceNames = new Set<string>()
  for (const table of ['countries', 'regions']) {
    const { data } = await supabase.from(table).select('name')
    for (const r of (data ?? []) as { name: string | null }[]) {
      if (r.name) knownPlaceNames.add(r.name.toLowerCase())
    }
  }

  const labelCache = new Map<string, string>()
  const { data: parents, error: parentError } = await supabase.from('geo_country_parent').select('child_code,parent_code')
  if (parentError) return jsonResponse({ success: false, error: 'country_equivalence_unavailable' }, 503, req)
  const resolveSearch = createCitySearchResolver(fetchWbEntities, parents ?? [], labelCache)
  let processed = 0, updated = 0, skipped = 0, failed = 0, aliasesWritten = 0
  // Class-gate tallies. `classRefused` is a decision about the entity;
  // `classUndetermined` is a failure to read one, and the two must stay apart:
  // only the former counts an attempt toward the terminal sentinel.
  let classRefused = 0, classUndetermined = 0
  // Entities that are a PART of a municipality (Ortsteil / Wohnplatz /
  // quarter). Never adopted as a city's identity; recorded with their P131
  // parent so the resolver can map the name onto the municipality.
  let classLocality = 0, localitiesRegistered = 0
  let wdTransient = 0
  // Coordinate corroboration. `coordRefused` is a decision about the CANDIDATE
  // (a namesake in the wrong place); `coordUnchecked` records that this arm
  // could say nothing, so a corpus drifting toward coordless rows is visible
  // rather than silently unguarded.
  let coordRefused = 0, coordUnchecked = 0
  // cities.name_local fills, and country language names with no code mapping
  // (reported verbatim so a gap in language-codes.ts is visible, not silent).
  let nativeFilled = 0
  const nativeUnmapped = new Set<string>()
  // Distinct P31 labels the whitelist did not recognise, reported verbatim so a
  // systematic gap in the vocabulary shows up as a rising, namable number.
  const unrecognisedClasses = new Set<string>()
  const results: Array<Record<string, unknown>> = []
  // Values Wikidata offered that are physically impossible, refused before they
  // could be written. Reported per run rather than dropped: a systematic upstream
  // change (a unit retired, a bot rewriting P2046) must show up as a rising
  // number, not as silence. Same reasoning as the `logodev_unauthorized` tally —
  // a refusal we cannot see is indistinguishable from nothing to refuse.
  const implausibleScalars: string[] = []
  let invalidPostalValues = 0
  // Articles refused because they describe another place, with the reason.
  const wikiRefused: Array<Record<string, unknown>> = []
  // The guard needs the region to tell namesakes in one country apart; the
  // snapshot RPC does not return it.
  const { data: regionRows, error: regionError } = await supabase
    .from('cities').select('id, region_name').in('id', rows.map((row) => row.id))
  if (regionError) return jsonResponse({ success: false, error: 'city_regions_unavailable' }, 503, req)
  const regions = new Map(((regionRows ?? []) as { id: string; region_name: string | null }[])
    .map((row) => [row.id, row.region_name]))

  for (const c of rows) {
    const started = Date.now()
    let status: string
    let missReason: string | null = null
    let providerFailure: WikidataReadError | null = null

    try {
      const { data: allowed, error: holdError } = await supabase.rpc('city_factual_research_allowed', { p_city_id: c.id })
      if (holdError) throw new Error('city_review_hold_check_unavailable')
      if (allowed !== true) {
        processed++; skipped++
        results.push({ id: c.id, name: c.name, status: 'deferred', reason: 'human_hold' })
        continue
      }
      const prov: Prov = { ...(c.field_provenance ?? {}) }
      // Staleness must be judged against provenance as it was BEFORE this run.
      // addCandidate() rewrites prov[field] with the freshly-fetched value, and
      // it runs before the write guard — so reading `prov` there compared the NEW
      // value against the OLD column and concluded a human had curated it.
      // Buenos Aires kept "Gregory Habib" while its own provenance already said
      // "Jorge Macri".
      const provBefore: Prov = JSON.parse(JSON.stringify(c.field_provenance ?? {}))
      const state: Status = { ...(c.enrichment_status ?? {}) }
      const update: Record<string, unknown> = {}
      const rankFixed: string[] = []
      let pendingAliases: CityNameAlias[] = []
      let pendingLocality: CityLocalityProposal | null = null
      const country = c.countries?.name ?? null
      const langInfo = countryLanguageCodes(c.countries?.languages)
      for (const u of langInfo.unmapped) nativeUnmapped.add(u)
      let searchedEntity: CityCandidateEntity | undefined

      // --- 1. QID: cached, or resolved from cleaned name candidates -------
      // `relink` ignores the cache and re-resolves. Needed after a resolver bug:
      // the cache is what makes a repeat visit cheap, so without an override a
      // wrong QID would be sticky forever.
      let qid = relink ? null : c.wikidata_qid
      let enwikiTitle = relink ? null : c.wikipedia_title
      const cand = cityNameCandidates(c.name, { country, knownPlaceNames })

      if (!qid) {
        if (cand.suspect && cand.suspectReason !== 'country_or_region_only') {
          bumpMiss(state, 'wikidata_link', 'name')
          missReason = `suspect_name:${cand.suspectReason}`
          enwikiTitle = null
        } else {
          const match = await withCircuitBreaker(supabase, 'wikidata.api', () => resolveSearch({
            queries: cand.queries, base: cand.base, originalName: c.name,
            countryCode: c.countries?.code ?? null, languages: langInfo.codes,
            latitude: c.latitude == null ? null : Number(c.latitude),
            longitude: c.longitude == null ? null : Number(c.longitude),
          }))
          qid = match.qid
          searchedEntity = match.entity
          enwikiTitle = searchedEntity?.enwikiTitle ?? null
          state.wikidata_search = { state: match.kind === 'ambiguous' || match.kind === 'unresolved' ? 'pending' : 'resolved',
            source: 'wikidata', at: new Date().toISOString(), detail: { outcome: match.kind, blocked_by: match.blockedBy ?? null, probes: match.probes } }
          if (!qid) {
            if (match.kind === 'no_match') bumpMiss(state, 'wikidata_link', 'wikidata')
            if (match.kind === 'ambiguous') update.needs_attention = true
            missReason = `candidate_search:${match.kind}`
          }
        }
      }

      // --- 2. Claims + sitelink (ONE request when the QID is cached) ------
      let facts: CityWdFacts | null = null
      if (qid) {
        const ent = searchedEntity ?? await withCircuitBreaker(supabase, 'wikidata.api', () => fetchEntity(qid!, langInfo.codes))
        if (ent === 'transient') {
          // Never bumpMiss: a throttled request says nothing about the entity.
          wdTransient++
          enwikiTitle = null
          missReason ??= 'wikidata_fetch_failed'
        } else if (!ent) {
          enwikiTitle = null
          bumpMiss(state, 'wikidata_link', 'wikidata')
          missReason ??= 'wikidata_entity_missing'
        } else {
          // --- 1b. Class gate. Nothing below may run for an entity that is not
          // a settlement: parseCityFacts would copy Illinois's population and
          // coordinates onto the row, and enwikiTitle would send step 3 to
          // fetch and publish a US state's Wikipedia lead as a city
          // description. Both are permanent and both re-derive weekly, so the
          // adoption happens INSIDE the settlement branch or not at all.
          const p31Qids = (ent.claims.P31 ?? [])
            .filter((st) => st.rank !== 'deprecated' && st.mainsnak?.snaktype === 'value')
            .map((st) => (st.mainsnak?.datavalue?.value as { id?: string } | undefined)?.id)
            .filter((q): q is string => Boolean(q))
          let p31Labels: string[] | null = null
          try {
            const m = await withCircuitBreaker(
              supabase, 'wikidata.api', () => resolveLabels(wdFetch, p31Qids, labelCache),
            )
            p31Labels = p31Qids.map((q) => m.get(q) ?? '').filter(Boolean)
            // Read fine, but no class carries an English label. That is not the
            // same as "no P31" and must not report as it: refuse on an
            // unnameable class and say so.
            if (p31Qids.length > 0 && p31Labels.length === 0) {
              p31Labels = ['(class has no English label)']
            }
          } catch (error) {
            // Provider backpressure must reach the batch deferral handler;
            // treating it as an optional missing label would retry too early.
            if (error instanceof WikidataReadError || error instanceof CircuitOpenError) throw error
            // Other optional label failures stay null -> 'undetermined'.
            p31Labels = null
          }
          const cls = cityClassVerdict(p31Labels)

          // --- 1c. Coordinate corroboration. The class gate answers "is this a
          // settlement"; a NAMESAKE passes it cleanly because the namesake IS a
          // settlement. The first live qid_gap dry run adopted Q2545992 (Long
          // Island, a city in KANSAS) for the New York island row and Q1184769
          // (Indiana, a PENNSYLVANIA borough) for the US-state row, the latter
          // filling that borough's population, area and elevation. Both are
          // permanent and both re-derive weekly, so geography gets a veto.
          // P625 rides in the claims already fetched -- no extra request.
          const p625 = bestStatement(ent.claims.P625)?.mainsnak?.datavalue?.value as
            { latitude?: number; longitude?: number } | undefined
          const geo = cityCoordVerdict(
            c.latitude == null ? null : Number(c.latitude),
            c.longitude == null ? null : Number(c.longitude),
            p625 ? Number(p625.latitude) : null,
            p625 ? Number(p625.longitude) : null,
          )

          // PERSIST THE VERDICT, in its OWN top-level key. It cannot live under
          // `wikidata_link`: `bumpMiss` and `markResolved` both REPLACE
          // `state.wikidata_link` wholesale, so a sub-key there is erased by the
          // very next pass and the metric reads "never swept" forever. Until this
          // landed the verdict existed only in the run report -- `coord_refused` is
          // a per-run counter -- so `city_wikidata_signals().coord_unswept` read
          // 3,031 of 3,032 rows, could never move, and hid the ~167 real
          // mismatches inside a number that looked like a backlog.
          //
          // `unchecked` is deliberately NOT stamped: no P625 on the entity, or no
          // coordinates on the row, is absence of evidence, and recording that as a
          // verdict is how 6,498 venues were written off as having no logo.
          // Shaped like `capital_scope`: the verdict is a finding about the PROBE,
          // so it rides in `detail` and `state` records that a decision was
          // reached. `state: 'resolved'` for BOTH verdicts on purpose -- a
          // disagreement is a completed check, not pending work, and marking it
          // pending would invite a selector to treat it as a retry target.
          if (geo.verdict === 'agree' || geo.verdict === 'disagree') {
            state.wikidata_coords = {
              state: 'resolved',
              source: 'wikidata',
              at: new Date().toISOString(),
              qid,
              detail: { verdict: geo.verdict, km: geo.distanceKm },
            }
          }

          if (cls.verdict === 'settlement' && geo.verdict === 'disagree') {
            // A decision about the candidate, not a failure to read one, so it
            // counts toward the terminal sentinel exactly as a class refusal does.
            //
            // THE HELD QID IS DELIBERATELY NOT CLEARED. Distance cannot tell a wrong
            // IDENTIFIER from wrong COORDINATES: Burj Hammoud sits at longitude
            // exactly 0.000000, so it measures 3,264 km from an entity that is
            // genuinely its own, and an auto-clear would have destroyed a correct
            // answer. `needs_attention` routes it to a human instead -- the same
            // call 99991790358713 made when it repaired 11 of 167 by hand.
            if (c.wikidata_qid && c.wikidata_qid === qid) update.needs_attention = true
            qid = null
            // Keep the stored title for human review, but do not use it below to
            // fetch or publish Wikipedia content after geography has vetoed the
            // entity. A cached title is not independent corroboration: it came
            // from the same QID that just disagreed.
            enwikiTitle = null
            coordRefused++
            bumpMiss(state, 'wikidata_link', 'coords')
            missReason ??= `refused_coords:${geo.distanceKm}km`.slice(0, 200)
          } else if (cls.verdict === 'settlement') {
            if (geo.verdict === 'unchecked') coordUnchecked++
            facts = parseCityFacts(ent.claims)
            enwikiTitle = ent.enwikiTitle ?? enwikiTitle
            markResolved(state, 'wikidata_link', 'wikidata', qid)
            if (c.wikidata_qid !== qid) update.wikidata_qid = qid
            if (enwikiTitle && c.wikipedia_title !== enwikiTitle) update.wikipedia_title = enwikiTitle
            // Fill-only aliases share the guarded city transaction.
            pendingAliases = ent.names
            // Native name, from the SAME adopted entity -- only inside the
            // settlement branch, so a refused namesake or a non-place can never
            // contribute one. Fill-if-empty: a curated value is never replaced.
            const native = parseCityNativeName(ent.claims, ent.labels, langInfo.codes)
            if (native) {
              addCandidate(prov, 'name_local', 'wikidata', native.name, {
                language: native.lang,
                source_identity: `${qid}#${native.source}`,
              })
              if (!c.name_local) {
                update.name_local = native.name
                update.name_local_lang = native.lang
              }
            }
          } else if (cls.verdict === 'locality') {
            // An Ortsteil is not a city. Do NOT adopt the QID (parseCityFacts
            // would copy the hamlet's facts onto the row and enwikiTitle would
            // publish its article as a city description). It IS a decision about
            // the entity, so it counts toward the terminal sentinel; the row
            // itself goes to a human to be merged into its municipality.
            const parentQid = (ent.claims.P131 ?? [])
              .filter((st) => st.rank !== 'deprecated' && st.mainsnak?.snaktype === 'value')
              .map((st) => (st.mainsnak?.datavalue?.value as { id?: string } | undefined)?.id)
              .find((q): q is string => Boolean(q)) ?? null
            classLocality++
            update.needs_attention = true
            state.wikidata_locality = {
              state: 'resolved',
              source: 'wikidata',
              at: new Date().toISOString(),
              qid,
              detail: { label: cls.label, parent_qid: parentQid },
            }
            // Teach the resolver: the next writer asking for this name near
            // here gets the municipality, never a fresh Ortsteil row. Needs the
            // entity's own coordinates (the anchor) and the parent's label;
            // without either, nothing is registered rather than something
            // guessed. A duplicate is a 23505 and is fine.
            if (!dryRun && parentQid && p625 && c.country_id) {
              let parentName: string | null = null
              try {
                const m = await withCircuitBreaker(
                  supabase, 'wikidata.api', () => resolveLabels(wdFetch, [parentQid], labelCache),
                )
                parentName = m.get(parentQid) ?? null
              } catch (error) {
                if (error instanceof WikidataReadError || error instanceof CircuitOpenError) throw error
                parentName = null
              }
              if (parentName) {
                pendingLocality = {
                  locality_qid: qid,
                  municipality_name: parentName,
                  municipality_qid: parentQid,
                  anchor_lat: Number(p625.latitude),
                  anchor_lng: Number(p625.longitude),
                  note: cls.label,
                }
              }
            }
            qid = null
            enwikiTitle = null
            bumpMiss(state, 'wikidata_link', 'locality')
            missReason ??= `locality_of:${parentQid ?? 'unknown'}:${cls.label ?? ''}`.slice(0, 200)
          } else if (cls.verdict === 'refused') {
            enwikiTitle = null
            // A decision about the entity, so it counts toward the terminal
            // sentinel: three of these and the row leaves the work list instead
            // of being re-offered forever.
            qid = null
            classRefused++
            if (cls.reason === 'unrecognised' && cls.label) unrecognisedClasses.add(cls.label)
            bumpMiss(state, 'wikidata_link', 'class')
            missReason ??= `refused_class:${cls.reason}${cls.label ? `:${cls.label}` : ''}`.slice(0, 200)
          } else {
            // Undetermined: we could not READ the class. Deliberately does NOT
            // bumpMiss. Counting a Wikidata outage as evidence about the row is
            // how 6,498 venues were stamped logo_fetched_at while the token was
            // dead and written off permanently.
            qid = null
            classUndetermined++
            enwikiTitle = null
            missReason ??= 'class_unreadable'
          }
        }
      }

      // --- 3. Wikipedia, always BY CACHED TITLE, never by cities.name -----
      if (enwikiTitle) {
        // A cached title is not proof of identity: Geneva, Alabama held "Geneva"
        // and received the text and coordinates of Geneva, Switzerland. Nothing
        // below may use an article that names another place.
        const wiki = await resolveCityWikiSource({
          title: enwikiTitle,
          city: {
            name: c.name, region_name: regions.get(c.id) ?? null, countryName: country,
            latitude: c.latitude == null ? null : Number(c.latitude),
            longitude: c.longitude == null ? null : Number(c.longitude),
          },
          wantFullText: !c.description || c.description.trim().length < 200,
          fetchSummary: (title) => withCircuitBreaker(supabase, 'wikipedia.api', () => fetchWikipediaSummary(title)),
          fetchExtract: (title) => withCircuitBreaker(supabase, 'wikipedia.api', () => fetchWikipediaExtract(title)),
        })
        if (wiki.refused.length) {
          wikiRefused.push({ id: c.id, name: c.name, adopted: wiki.title, refused: wiki.refused })
          // The title is wrong or unproven: never cache it, and drop what earlier
          // runs recorded from it, or corroboration would keep fusing it.
          if (wiki.title) update.wikipedia_title = wiki.title
          else delete update.wikipedia_title
          // A refused article that came with the held QID puts the QID in doubt.
          if (!wiki.title || qid) update.needs_attention = true
          for (const field of ['description', 'image_url', 'coords']) dropCandidate(prov, field, 'wikipedia')
          if (!wiki.title) {
            bumpMiss(state, 'wikipedia_page', 'identity')
            missReason ??= `refused_wikipedia:${wiki.refused[0].reason}`
          }
        }
        enwikiTitle = wiki.title
        const { summary, extract } = wiki
        if (enwikiTitle && extract) {
          const retrievedAt = new Date().toISOString()
          const sourceUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(enwikiTitle.replaceAll(' ', '_'))}`
          const sourceIdentity = `${qid ?? 'no-qid'}:${enwikiTitle}`
          const sourceHash = await sha256Text(extract)
          const metadata = {
            source_url: sourceUrl,
            source_identity: sourceIdentity,
            retrieved_at: retrievedAt,
            source_hash: sourceHash,
            language: 'en',
            confidence: 1,
          }
          addCandidate(prov, 'description', 'wikipedia', extract, metadata)
          if (!c.description || c.description.trim().length < 40) {
            update.description = extract
            prov.description = { ...prov.description, source: 'wikipedia', ...metadata }
          }
        }
        if (enwikiTitle && summary?.thumbnail) {
          const imageMetadata = {
            source_url: `https://en.wikipedia.org/wiki/${encodeURIComponent(enwikiTitle.replaceAll(' ', '_'))}`,
            source_identity: `${qid ?? 'no-qid'}:${enwikiTitle}`,
            retrieved_at: new Date().toISOString(),
            source_hash: await sha256Text(summary.thumbnail),
            language: 'en',
            confidence: 1,
            license: 'unknown',
          }
          addCandidate(prov, 'image_url', 'wikipedia', summary.thumbnail, imageMetadata)
        }
        if (typeof summary?.lat === 'number' && typeof summary?.lon === 'number') {
          addCandidate(prov, 'coords', 'wikipedia', { lat: summary.lat, lng: summary.lon })
          if (c.latitude == null || c.longitude == null) {
            update.latitude = summary.lat
            update.longitude = summary.lon
          }
        }
      } else if (qid) {
        bumpMiss(state, 'wikipedia_page', 'wikipedia')
      }

      // On a relink, every value THIS ENGINE wrote from Wikidata is re-derived —
      // not just when the QID changes. Buenos Aires is why: its mayor was written
      // while the row pointed at an unrelated Córdoba town, and by the time the
      // QID had been corrected to Q1486 the "entity changed" test no longer fired,
      // so the wrong mayor survived the repair. Provenance still gates it, so a
      // human-curated value is never touched.
      const stale = (field: string, current: unknown) =>
        relink && ourWikidataValue(provBefore, field, current)

      /**
       * A field we own that the correct entity has no value for must be CLEARED,
       * not left holding the old answer. Without this a relink can only replace,
       * never retract.
       */
      const clearIfStale = (field: string, current: unknown, fresh: unknown) => {
        if (fresh == null && current != null && stale(field, current)) update[field] = null
      }

      // --- 4. Group-A columns, empty-only --------------------------------
      if (facts) {
        // THIS is the path that wrote every impossible scalar in the corpus —
        // 181 areas, El Reno at 8,300,000,226 km2 — not `pipeline-validate`,
        // which only ever sees `ingestion_staging` and is not on this code path
        // at all. A plausibility check added only to the validator would not have
        // stopped any of it. Reject here, BEFORE addCandidate, so an impossible
        // value does not become provenance either; and count it, so a systematic
        // upstream change shows up as a number rather than as silence.
        const scalarReject = (field: 'area_km2' | 'elevation_m' | 'population', v: number) => {
          implausibleScalars.push(`${c.id}:${field}=${v}`)
        }
        if (facts.population != null && !plausibleCityScalar('population', facts.population)) {
          scalarReject('population', facts.population)
        } else if (facts.population != null) {
          addCandidate(prov, 'population', 'wikidata', facts.population)
          if (c.population == null || stale('population', c.population)) update.population = facts.population
          else if (applyRankFix('population', c.population, facts.population, provBefore, update)) rankFixed.push('population')
        }
        if (facts.area_km2 != null && !plausibleCityScalar('area_km2', facts.area_km2)) {
          scalarReject('area_km2', facts.area_km2)
        } else if (facts.area_km2 != null) {
          addCandidate(prov, 'area_km2', 'wikidata', facts.area_km2)
          if (c.area_km2 == null || stale('area_km2', c.area_km2)) update.area_km2 = facts.area_km2
          else if (applyRankFix('area_km2', c.area_km2, facts.area_km2, provBefore, update)) rankFixed.push('area_km2')
        }
        if (facts.elevation_m != null && !plausibleCityScalar('elevation_m', facts.elevation_m)) {
          scalarReject('elevation_m', facts.elevation_m)
        } else if (facts.elevation_m != null) {
          addCandidate(prov, 'elevation_m', 'wikidata', facts.elevation_m)
          if (c.elevation_m == null || stale('elevation_m', c.elevation_m)) update.elevation_m = facts.elevation_m
          else if (applyRankFix('elevation_m', c.elevation_m, facts.elevation_m, provBefore, update)) rankFixed.push('elevation_m')
        }
        if (facts.official_website) {
          addCandidate(prov, 'official_website', 'wikidata', facts.official_website)
          if (!c.official_website || stale('official_website', c.official_website)) update.official_website = facts.official_website
        }

        // Columns that were at literal 0% before this change.
        const postalEvidence = cityPostalEvidence(c.countries?.code, facts.postal_codes)
        invalidPostalValues += postalEvidence.rejected.length
        if (postalEvidence.accepted.length) {
          addCandidate(prov, 'postal_codes', 'wikidata', postalEvidence.accepted)
          if (isEmptyArr(c.postal_codes) || stale('postal_codes', c.postal_codes)) update.postal_codes = postalEvidence.accepted
          markResolved(state, 'postal_codes', 'wikidata')
        } else {
          // A malformed or range-only source statement is not authoritative
          // evidence that a previously saved/human value is absent. Leave it
          // untouched; a source-backed correction is separate work.
          if (!postalEvidence.rejected.length) clearIfStale('postal_codes', c.postal_codes, undefined)
          bumpMiss(state, 'postal_codes', 'wikidata')
        }

        if (facts.area_codes?.length) {
          addCandidate(prov, 'area_codes', 'wikidata', facts.area_codes)
          if (isEmptyArr(c.area_codes) || stale('area_codes', c.area_codes)) update.area_codes = facts.area_codes
          markResolved(state, 'area_codes', 'wikidata')
        } else { clearIfStale('area_codes', c.area_codes, undefined); bumpMiss(state, 'area_codes', 'wikidata') }

        // QID-valued fields resolve their labels in one batched call.
        const refQids = [
          ...facts.refs.sister_cities, ...facts.refs.local_language,
          ...facts.refs.climate_type, ...facts.refs.economy_sectors,
        ]
        const labels = refQids.length
          ? await withCircuitBreaker(supabase, 'wikidata.api', () => resolveLabels(wdFetch, refQids, labelCache))
          : new Map<string, string>()
        const named = applyLabels(facts.refs, labels)

        if (named.sister_cities?.length) {
          addCandidate(prov, 'sister_cities', 'wikidata', named.sister_cities)
          if (isEmptyArr(c.sister_cities) || stale('sister_cities', c.sister_cities)) update.sister_cities = named.sister_cities
          markResolved(state, 'sister_cities', 'wikidata')
        } else { clearIfStale('sister_cities', c.sister_cities, undefined); bumpMiss(state, 'sister_cities', 'wikidata') }

        if (named.local_language) {
          addCandidate(prov, 'local_language', 'wikidata', named.local_language)
          if (!c.local_language || stale('local_language', c.local_language)) update.local_language = named.local_language
          markResolved(state, 'local_language', 'wikidata')
        } else { clearIfStale('local_language', c.local_language, undefined); bumpMiss(state, 'local_language', 'wikidata') }

        if (named.climate_type) {
          addCandidate(prov, 'climate_type', 'wikidata', named.climate_type)
          if (!c.climate_type || stale('climate_type', c.climate_type)) update.climate_type = named.climate_type
          markResolved(state, 'climate_type', 'wikidata')
        } else { clearIfStale('climate_type', c.climate_type, undefined); bumpMiss(state, 'climate_type', 'wikidata') }

        if (named.economy_sectors?.length) {
          addCandidate(prov, 'economy_sectors', 'wikidata', named.economy_sectors)
          if (isEmptyArr(c.economy_sectors) || stale('economy_sectors', c.economy_sectors)) update.economy_sectors = named.economy_sectors
          markResolved(state, 'economy_sectors', 'wikidata')
        } else { clearIfStale('economy_sectors', c.economy_sectors, undefined); bumpMiss(state, 'economy_sectors', 'wikidata') }
      }

      // The QID/title cache is infrastructure, not a data fill — excluding it
      // keeps `updated` an honest count of columns a reader would notice.
      const filled = Object.keys(update).filter(k => k !== 'wikidata_qid' && k !== 'wikipedia_title')

      // --- 5. Write -------------------------------------------------------
      // last_refreshed_at is stamped on EVERY visit, even when nothing was
      // filled. It is not bookkeeping — it is the selector's round-robin cursor
      // (cities_due_for_refresh orders by last_refreshed_at ASC NULLS FIRST). An
      // earlier revision skipped the write when no column changed, to save the
      // spine + profile upsert and the search_documents HNSW churn; that turned
      // every unfillable city into a permanent queue-head and the sweep stalled
      // at 0 updated per batch. The real saving is the terminal sentinel, which
      // removes exhausted cities from the pool altogether.
      if (!dryRun) {
        update.field_provenance = prov
        update.enrichment_status = state
        update.last_refreshed_at = new Date().toISOString()
        let write = await applyCityFactualPatch(supabase, c, update, pendingAliases, pendingLocality)
        let upErr = write.error

        // Two live cities resolving to the same Wikidata entity — caught by
        // uq_cities_wikidata_qid. In practice these are duplicate ROWS for one
        // real city ("Athen"/"Athens", "Distrito Federal"/"Mexico City"), so the
        // facts are correct for both and worth keeping; only the unique QID can
        // be held by one row. Verified on the live conflicts: Athens→Haris
        // Doukas, Ghent→Mathias De Clercq, Freiburg→Martin Horn are all right.
        // Flag the row — the collision is a genuine duplicate signal for dedup.
        if (upErr && /uq_cities_wikidata_qid/.test(upErr.message)) {
          delete update.wikidata_qid
          state.wikidata_link = {
            state: 'pending', source: 'wikidata', at: new Date().toISOString(), qid: qid ?? undefined,
          }
          update.enrichment_status = { ...state, qid_conflict: { qid, at: new Date().toISOString() } }
          update.needs_attention = true
          write = await applyCityFactualPatch(supabase, c, update, pendingAliases, pendingLocality)
          upErr = write.error
          missReason = `qid_conflict:${qid}`
        }
        if (write.blocked) {
          processed++; skipped++
          results.push({ id: c.id, name: c.name, status: 'deferred', reason: write.blocked })
          continue
        }
        if (upErr) throw new Error(upErr.message)
        aliasesWritten += write.aliasesWritten
        localitiesRegistered += write.localitiesWritten
        await supabase.from('city_quality_signals').insert({
          city_id: c.id, signal_type: 'enrichment',
          value: Math.min(1, filled.length / 8),
          source: STEP,
          details: { filled, qid, wikipedia: !!enwikiTitle, wikidata: !!facts, rank_fixed: rankFixed },
        }).then(() => {}, () => {})
      }

      if (update.name_local) nativeFilled++
      if (filled.length) { status = 'done'; updated++ }
      else {
        status = 'skipped'; skipped++
        missReason ??= qid ? 'no_empty_fields' : 'unresolved'
      }
      results.push({
        id: c.id, name: c.name, qid, filled, rank_fixed: rankFixed, reason: missReason,
        // Carried so a dry run can be READ: an endonym is checked by eye.
        ...(update.name_local ? { name_local: update.name_local, name_local_lang: update.name_local_lang } : {}),
      })
    } catch (e) {
      if (e instanceof CircuitOpenError) {
        return jsonResponse({ phase: 'link', revision: FN_REVISION, processed, updated, skipped, failed,
          scope, dry_run: dryRun, aliases_written: aliasesWritten, name_local_filled: nativeFilled,
          localities_registered: localitiesRegistered, circuit_open: e.apiName, results }, 503, req)
      }
      status = 'failed'; failed++
      if (e instanceof WikidataReadError) { providerFailure = e; wdTransient++ }
      // enrichment_log is service-role-only and is the durable diagnostic
      // record, so it keeps the raw text; the HTTP body gets the safe code.
      missReason = (e instanceof Error ? e.message : String(e)).slice(0, 200)
      results.push({ id: c.id, name: c.name, status: 'error', error: errCode(e),
        ...(providerFailure ? { source_error: providerFailure.code } : {}) })
    }

    processed++
    if (!dryRun) {
      // Every non-done outcome now carries a machine-readable reason. The old
      // code wrote a bare `skipped`, which is why 2,921 identical rows over 30
      // days were indistinguishable from "already complete".
      await supabase.from('enrichment_log').insert({
        entity_type: 'city', entity_id: c.id, step: STEP, status,
        error_message: status === 'done' ? null : missReason,
        duration_ms: Date.now() - started,
      }).then(() => {}, () => {})
    }
    if (providerFailure) {
      // A retryable upstream answer (maxlag, 429, 5xx) means Wikidata is busy,
      // not that this function failed. Answering 503 counted it as a failed run
      // and three of them auto-paused city_alias_harvest on 2026-10-29. The
      // batch still stops here; the next tick picks the city up again.
      const response = jsonResponse({
        phase: 'link', revision: FN_REVISION, processed, updated, skipped, failed, scope,
        aliases_written: aliasesWritten, name_local_filled: nativeFilled,
        localities_registered: localitiesRegistered,
        wikidata_fetch_failed: wdTransient, source_error: providerFailure.code,
        deferred: providerFailure.retryable,
        retry_after_seconds: providerFailure.retryAfterSeconds, dry_run: dryRun, results,
      }, providerFailure.retryable ? 200 : 503, req)
      response.headers.set('Retry-After', String(providerFailure.retryAfterSeconds))
      return response
    }
  }

  return jsonResponse({
    phase: 'link', revision: FN_REVISION, processed, updated, skipped, failed,
    scope,
    aliases_written: aliasesWritten,
    name_local_filled: nativeFilled,
    ...(nativeUnmapped.size ? { name_local_unmapped_languages: [...nativeUnmapped].sort() } : {}),
    class_refused: classRefused,
    class_undetermined: classUndetermined,
    class_locality: classLocality,
    localities_registered: localitiesRegistered,
    wikidata_fetch_failed: wdTransient,
    coord_refused: coordRefused,
    coord_unchecked: coordUnchecked,
    wikipedia_refused: wikiRefused.length,
    wikipedia_refusals: wikiRefused.slice(0, 20),
    unrecognised_classes: [...unrecognisedClasses].slice(0, 20),
    implausible_scalars_rejected: implausibleScalars.length,
    invalid_postal_values_rejected: invalidPostalValues,
    implausible_scalars: implausibleScalars.slice(0, 20),
    dry_run: dryRun, results,
  }, failed > 0 ? 500 : 200, req)
}

// ------------------------------------------------------------------ phase: sparql

async function runSparql(supabase: Db, query: string): Promise<SparqlBinding[]> {
  const d = await withCircuitBreaker(supabase, 'wikidata.sparql', async () => {
    const r = await fetchJson(sparqlUrl(query), SPARQL_TIMEOUT, 'application/sparql-results+json')
    if (!r) throw new Error('wdqs_request_failed')
    return r
  })
  return (d?.results as { bindings?: SparqlBinding[] } | undefined)?.bindings ?? []
}

/**
 * Drop every code that public.airport_service does not vouch for. Returns
 * undefined when nothing survives, so the caller records a miss rather than a
 * resolution -- a city whose only P931 result is a railway station has not been
 * answered, and must stay eligible for a later pass.
 */
function gateAirports(ap: AirportPick | undefined, gate: Map<string, string>): AirportPick | undefined {
  if (!ap) return undefined
  const airport_codes = ap.airport_codes.filter(c => gate.has(c))
  if (!airport_codes.length) return undefined
  const major_airport_code = ap.major_airport_code && gate.has(ap.major_airport_code)
    ? ap.major_airport_code
    : undefined
  return { airport_codes, major_airport_code, labels: airport_codes.map(c => gate.get(c) ?? '') }
}

async function runSparqlPhase(
  supabase: Db, req: Request, rows: CityRow[], dryRun: boolean, cap: number,
): Promise<Response> {
  // rows is over-fetched (see selectLimit); take the first `cap` linked cities.
  const byQid = new Map<string, CityRow>()
  for (const r of rows) {
    if (!r.wikidata_qid || byQid.has(r.wikidata_qid)) continue
    if (byQid.size >= cap) break
    byQid.set(r.wikidata_qid, r)
  }
  if (!byQid.size) {
    return jsonResponse({ phase: 'sparql', processed: 0, message: 'no linked cities in batch' }, 200, req)
  }

  const airports = new Map<string, AirportPick>()
  const universities = new Map<string, string[]>()
  const capitals = new Map<string, CapitalPick>()
  const qids = [...byQid.keys()]

  try {
    for (let i = 0; i < qids.length; i += SPARQL_CHUNK) {
      const chunk = qids.slice(i, i + SPARQL_CHUNK)
      for (const [q, v] of pickAirports(await runSparql(supabase, airportQuery(chunk)))) airports.set(q, v)
      for (const [q, v] of pickUniversities(await runSparql(supabase, universityQuery(chunk)))) universities.set(q, v)
      for (const [q, v] of pickCapitals(await runSparql(supabase, capitalQuery(chunk)))) capitals.set(q, v)
    }
  } catch (e) {
    if (e instanceof CircuitOpenError) {
      return jsonResponse({ phase: 'sparql', revision: FN_REVISION, circuit_open: e.apiName, processed: 0 }, 503, req)
    }
    return jsonResponse({ phase: 'sparql', revision: FN_REVISION, error: errCode(e), processed: 0 }, 503, req)
  }

  // P931 ("place served by transport hub") says nothing about passenger traffic,
  // so on its own it wrote rail stations (Boston ZTO), heliports (Algeciras AEI),
  // closed airports (Berlin SXF) and GA fields (Houston EFD) into
  // cities.airport_codes -- 27% of the corpus, measured 2026-08-25. Every code
  // is checked against public.airport_service (OurAirports, scheduled passenger
  // service only) before it is written. The table also supplies the airport name,
  // which is more reliable than the Wikidata label and is positionally safe.
  const gate = new Map<string, string>()
  const seenCodes = [...new Set([...airports.values()].flatMap(a => a.airport_codes))]
  if (seenCodes.length) {
    const { data: gateRows, error: gateErr } = await supabase
      .from('airport_service').select('iata_code, name').in('iata_code', seenCodes)
    // Fail CLOSED: an unreadable gate must not be treated as "everything passes".
    if (gateErr) return jsonResponse({ phase: 'sparql', revision: FN_REVISION, error: 'airport_gate_unavailable', processed: 0 }, 503, req)
    for (const g of (gateRows ?? []) as Array<{ iata_code: string; name: string }>) gate.set(g.iata_code, g.name)
  }

  let updated = 0, skipped = 0, failed = 0
  const results: Array<Record<string, unknown>> = []

  for (const [qid, c] of byQid) {
    const started = Date.now()
    const prov: Prov = { ...(c.field_provenance ?? {}) }
    const state: Status = { ...(c.enrichment_status ?? {}) }
    const update: Record<string, unknown> = {}

    const ap = gateAirports(airports.get(qid), gate)
    if (ap?.airport_codes.length) {
      addCandidate(prov, 'airport_codes', 'wikidata.sparql', ap.airport_codes)
      if (isEmptyArr(c.airport_codes)) update.airport_codes = ap.airport_codes
      if (ap.major_airport_code) {
        addCandidate(prov, 'major_airport_code', 'wikidata.sparql', ap.major_airport_code)
        if (!c.major_airport_code) update.major_airport_code = ap.major_airport_code
      }
      // transportation_info carries ONLY what we actually know: the airports.
      // No "well-connected bus network" — that has no source and would be
      // invention. CityTravelTab renders every key of this object as a visible
      // label/value row, so provenance lives in field_provenance, not in here.
      if (!c.transportation_info || Object.keys(c.transportation_info).length === 0) {
        const majorName = ap.major_airport_code ? gate.get(ap.major_airport_code) : undefined
        const line = ap.major_airport_code
          ? `${ap.major_airport_code}${majorName ? ` — ${majorName}` : ''}`
          : ap.airport_codes.join(', ')
        update.transportation_info = { airports: line }
        addCandidate(prov, 'transportation_info', 'wikidata.sparql', update.transportation_info)
      }
      markResolved(state, 'airports', 'wikidata.sparql', qid)
    } else {
      bumpMiss(state, 'airports', 'wikidata.sparql')
    }

    const uni = universities.get(qid)
    if (uni?.length) {
      addCandidate(prov, 'universities', 'wikidata.sparql', uni)
      if (isEmptyArr(c.universities)) update.universities = uni
      markResolved(state, 'universities', 'wikidata.sparql', qid)
    } else {
      bumpMiss(state, 'universities', 'wikidata.sparql')
    }

    // Capital scope. Unlike every other field here this one is NOT fill-if-empty,
    // because `is_regional_capital` is NOT NULL DEFAULT false and an unprobed row
    // is therefore indistinguishable from a probed negative. The state key
    // `capital_scope` carries that distinction instead, and it is what decides
    // whether this is a first write or a correction.
    //
    // Every city in this batch was asked (both catch branches above return, so
    // the loop is only reached when all chunks succeeded), so a city absent from
    // `capitals` is a NEGATIVE finding — Wikidata holds no live P1376 for it —
    // not an unanswered one. `bumpMiss` would be wrong here: it would eventually
    // stamp data_unavailable on a city we have a perfectly good answer for.
    const cap = capitals.get(qid)
    const wantRegional = cap?.regional ?? false
    const wantRegionOf = cap?.regionOf ?? null
    // Read the guard BEFORE addCandidate: addCandidate rewrites prov[field] with
    // the fresh value, so a guard read afterwards compares the NEW value against
    // the OLD column and concludes a human curated it. That is the trap that let
    // Buenos Aires keep a wrong mayor through two relink passes.
    const capIsOurs = state.capital_scope?.state !== 'resolved'
      || ourWikidataValue(prov, 'is_regional_capital', c.is_regional_capital ?? false)
    addCandidate(prov, 'is_regional_capital', 'wikidata.sparql', wantRegional)
    if (wantRegionOf) addCandidate(prov, 'capital_of_region', 'wikidata.sparql', wantRegionOf)
    if (capIsOurs) {
      if ((c.is_regional_capital ?? false) !== wantRegional) update.is_regional_capital = wantRegional
      if ((c.capital_of_region ?? null) !== wantRegionOf) update.capital_of_region = wantRegionOf
    }
    // Written as one assignment rather than markResolved + a follow-up mutation,
    // so `detail` does not depend on how the Status index type narrows.
    //
    // `national` is RECORDED, never applied: `is_capital` is derived from
    // `countries.capital` and keeps exactly one writer. A Wikidata disagreement
    // is something to look at, not something to act on automatically.
    state.capital_scope = {
      state: 'resolved',
      source: 'wikidata.sparql',
      at: new Date().toISOString(),
      qid,
      detail: {
        national: cap?.national ?? false,
        regional: wantRegional,
        units: cap?.units ?? [],
      },
    }

    const filled = Object.keys(update)
    // Stamp last_refreshed_at on every visit — see the note in runLinkPhase; it
    // is the selector's cursor, not bookkeeping.
    if (!dryRun) {
      update.field_provenance = prov
      update.enrichment_status = state
      update.last_refreshed_at = new Date().toISOString()
      const write = await applyCityFactualPatch(supabase, c, update)
      if (write.blocked) {
        skipped++
        results.push({ id: c.id, name: c.name, qid, status: 'deferred', reason: write.blocked })
        continue
      }
      if (write.error) {
        failed++
        results.push({ id: c.id, name: c.name, qid, status: 'error', error: errCode(new Error(write.error.message)) })
        continue
      }
      await supabase.from('enrichment_log').insert({
        entity_type: 'city', entity_id: c.id, step: `${STEP}:sparql`,
        status: filled.length ? 'done' : 'skipped',
        error_message: filled.length ? null : 'no_sparql_results',
        duration_ms: Date.now() - started,
      }).then(() => {}, () => {})
    }
    if (filled.length) updated++; else skipped++
    results.push({ id: c.id, name: c.name, qid, filled })
  }

  return jsonResponse(
    { phase: 'sparql', revision: FN_REVISION, processed: byQid.size, updated, skipped, failed, dry_run: dryRun, results }, failed > 0 ? 500 : 200, req,
  )
}
