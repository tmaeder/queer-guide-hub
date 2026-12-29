import { getServiceClient, requireAdmin, jsonResponse, errorResponse, corsResponse } from '../_shared/supabase-client.ts'
import { hasValidWebhookSecret } from '../_shared/webhook-auth.ts'
import { classifyGeocodedCityName } from '../_shared/admin-unit-name.ts'
import {
  buildForwardQuery,
  countryContradicts,
  haversineKm,
  hasLocalityContext,
  anchorContradicts,
  centroidRepairAnchor,
  cityAnchor,
  type GeoAnchor,
  isBareStreetAddress,
  isLocalityFallback,
  normPostal,
  postalContradicts,
  postalJobOutcome,
  canStartPostalRequest,
  postalQueueAction,
  stampGeocode,
  houseNumberContradicts,
  photonToNominatim,
  placeContradicts,
  type CountryRef,
  type PhotonFeature,
  type GeoVenue,
} from './geocode-guard.ts'
import { runVenuePostalJob, type VenuePostalContext, type VenuePostalResult } from './venue-postal-guard.ts'
import { trimTrailingSlashes } from '../_shared/trim-trailing-slashes.ts'
import {
  flushPhotonMetrics,
  photonReverse as photonReverseRaw,
  photonSearch as photonSearchRaw,
  photonThrottleMs,
  type PhotonUpstream,
  photonBatchPaused,
} from '../_shared/photon-client.ts'

// Batch geocode venues missing city data.
// Two modes controlled by `mode` param:
//   "reverse" (default) — venues with coords but no city_id → reverse geocode
//   "forward"           — venues with address but no coords → forward geocode
//
// Uses Nominatim (public or self-hosted). Public rate limit: 1 req/sec.
// Call with: { "mode": "forward", "batch_size": 25 }
// Idempotent & resumable — always picks the next unprocessed batch.

const NOMINATIM_BASE = trimTrailingSlashes(Deno.env.get('NOMINATIM_URL') || 'https://nominatim.openstreetmap.org')
const NOMINATIM_AUTH = Deno.env.get('NOMINATIM_BASIC_AUTH') || ''
// Photon pacing follows whichever upstream answered last (_shared/photon-client.ts):
// ~1.1 s after komoot, ~50 ms after our own instance.
const CALLER = 'backfill-venue-cities'
let photonUpstream: PhotonUpstream = 'komoot'
const photonPause = () => sleep(photonThrottleMs(photonUpstream))
// Soft deadline for a batch loop. The forward cron posts with
// timeout_milliseconds := 55000; break early and resume next tick instead of
// having the whole invocation cut off mid-write.
const MAX_RUN_MS = Number(Deno.env.get('GEOCODE_MAX_RUN_MS') || 45000)

interface NominatimAddress {
  city?: string
  town?: string
  village?: string
  municipality?: string
  county?: string
  state?: string
  postcode?: string
  country?: string
  country_code?: string
}

interface NominatimResult {
  lat?: string
  lon?: string
  class?: string
  type?: string
  addresstype?: string
  display_name?: string
  address?: NominatimAddress
}

interface VenueResult {
  id: string
  status: string
  city_name?: string
  city_id?: string
}

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)) }

function nominatimHeaders(): Record<string, string> {
  const h: Record<string, string> = {
    'User-Agent': 'QueerGuide/1.0 (https://queer.guide)',
    'Accept': 'application/json',
  }
  if (NOMINATIM_AUTH) {
    h['Authorization'] = `Basic ${btoa(NOMINATIM_AUTH)}`
  }
  return h
}

// Shared: turn a geocoded city name into a city_id.
//
// This function used to own its own probe ladder — name+country ilike, then
// city_aliases, then a plain insert with a re-fetch on failure. It was the best
// of the five insert paths and still the wrong place for the logic: it is also
// the ONLY live creator of cities on this platform (re-measured 2026-10-13:
// 13,125 rows in 30 days, 1,400/day, against 93 from geonames and 76 from
// venue-city-match), and 128 of the 249 sub-2 km duplicate pairs on production
// involve a row it minted. Every probe it had keyed on the string,
// so an exonym or a qualified variant read as a brand-new city.
//
// It now delegates to `city_resolve_or_create`, which probes the QID, both TOTAL
// unique keys, name_normalized and city_aliases, resolves through
// duplicate_of_id, and refuses on ambiguity instead of picking. The 23505
// re-fetch that used to live here is inside the RPC, under the same advisory
// lock as the insert, so a race resolves rather than returning null.
//
// Coordinates are passed through and matter twice: they clear the RPC's
// evidence bar for a create, and they are what a later duplicate sweep would
// need to reunite the row if this one ever is a duplicate after all.
//
// The geocoder's label is cleaned first (_shared/admin-unit-name.ts): wrapper
// words like "Municipal Unit" are stripped so "Heraklion Municipal Unit" can
// match Heraklion instead of minting a second one, and a city SUBDIVISION
// ("Botanica Sector") or a local-script name may only link to an existing city
// — p_allow_create=false makes the resolver refuse, and the refusal is queued.
//
// `sourceSlug` NAMES THE PROVIDER AND THE CALLER MUST PASS IT. It used to be the
// hardcoded literal 'nominatim-geocode' for all four call sites, including the
// two that call PHOTON — and that mislabel cost a full diagnosis on 2026-10-13.
// `cities.data_source` said every one of 13,125 rows came from Nominatim, so the
// obvious fix for those rows having no identifier was "stop discarding the
// `extratags.wikidata` Nominatim returns". Nominatim does return one (probed
// live: 13 of 14 reachable rows carried a usable identifier) and it is not the
// producer — public Nominatim has 403'd this egress since 2026-09-24, which is
// why photonSearch and photonReverseCity exist, and Photon's response carries
// NO identifier of any kind: its properties are osm_type / osm_id / osm_key /
// osm_value / name / city / county / country / postcode, where osm_id belongs to
// the matched FEATURE (a street, a nature reserve) and `city` is a bare label.
// There was nothing being thrown away. READ THE PRODUCER, NEVER THE data_source
// STRING — and the rows already written keep their old label, because it is the
// honest record of what this code claimed at the time.
async function matchCity(
  supabase: ReturnType<typeof getServiceClient>,
  rawCityName: string,
  countryCode: string | null,
  coords?: { lat: number; lon: number } | null,
  sourceSlug: 'photon-geocode' | 'nominatim-geocode' = 'nominatim-geocode',
  // The venue this answer is for. Queued with the refusal so the drain can
  // link the venue once the city resolves; without it a resolved row links
  // nothing (147 venues sat city-less behind resolvable rows, 2026-12-25).
  venueId?: string,
): Promise<{ id: string; country_id: string } | null> {
  const { name: cityName, allowCreate, reason: createBlock } = classifyGeocodedCityName(rawCityName)
  const { data, error } = await supabase.rpc('city_resolve_or_create', {
    p_name: cityName,
    p_country_code: countryCode,
    p_lat: coords?.lat ?? null,
    p_lng: coords?.lon ?? null,
    p_source_slug: sourceSlug,
    p_allow_create: allowCreate,
    p_actor: 'venue-geocode',
  })

  if (error) {
    console.error(`matchCity: resolver failed for "${cityName}" (${countryCode}): ${error.message}`)
    return null
  }

  const row = (Array.isArray(data) ? data[0] : data) as
    | { city_id: string | null; action: string; match_type: string | null; reason: string | null }
    | undefined
  if (!row) return null

  if (row.action === 'refused' || !row.city_id) {
    // A refusal is a decision, not a failure, and it has to be recorded
    // somewhere a human can see it — otherwise "we declined to guess" is
    // indistinguishable from "the geocoder returned nothing", which is how a
    // silent gap grows. `no_country` is the one exception: it fires on every
    // venue whose address has no country at all, it is not about this city, and
    // queueing it would drown the queue in rows nobody can action.
    if (row.reason && row.reason !== 'no_country') {
      // Without the country the drain can only ever answer `no_country`: all
      // 1,624 venue rows queued before 2026-12-25 were parked that way.
      const countryId = countryCode ? await resolveCountryId(supabase, countryCode) : null
      const { error: qErr } = await supabase.rpc('city_resolve_enqueue', {
        p_name: cityName,
        p_country_id: countryId,
        p_requester_ref: venueId ?? null,
        p_lat: coords?.lat ?? null,
        p_lng: coords?.lon ?? null,
        // A create we blocked reads better in the queue under its real cause.
        p_reason: createBlock && !allowCreate ? `${row.reason}:${createBlock}` : row.reason,
        p_requester: 'venue-geocode',
      })
      if (qErr) console.warn(`matchCity: enqueue failed for "${cityName}": ${qErr.message}`)
    }
    return null
  }

  const { data: city } = await supabase
    .from('cities')
    .select('id, country_id')
    .eq('id', row.city_id)
    .maybeSingle()
  if (!city) return null

  if (row.action === 'created') {
    console.log(`Auto-created city: ${cityName} (${countryCode})`)
  }
  return city as { id: string; country_id: string }
}

async function resolveCountryId(
  supabase: ReturnType<typeof getServiceClient>,
  countryCode: string,
): Promise<string | null> {
  const { data } = await supabase
    .from('countries')
    .select('id')
    .eq('code', countryCode)
    .is('duplicate_of_id', null)
    .limit(1)
    .single()
  return data?.id || null
}

function extractCity(addr: NominatimAddress): string | null {
  return addr.city || addr.town || addr.village || addr.municipality || null
}

// ── Forward geocode core: build from the whole row, refuse a contradiction ───
//
// This used to be `q=<address>` and nothing else, with the first global hit
// written unvalidated. Nominatim answers a bare street name with whatever
// street of that name it ranks highest ANYWHERE, so "Möhnestraße 59" resolved
// to Oberhausen while the venue's own postal_code said 59755 Arnsberg — 85 km
// away, with Oberhausen's coordinates and Oberhausen's city_id, and city_id
// feeds safety_gated through location_is_high_risk. The row already carried
// every fact needed to both ask the right question and catch the wrong answer;
// nothing looked at any of it.
//
// Two rules, same as the same-name city collision work (20260802090844):
// constrain the query with everything the row knows, and BLOCK rather than
// guess when the answer contradicts the row. A null coordinate is recoverable,
// a wrong one is not.
//
// The pure half (query building + the contradiction guards) lives in
// ./geocode-guard.ts so it is testable — this module calls Deno.serve.

const countryRefCache = new Map<string, CountryRef | null>()

async function countryRefById(
  supabase: ReturnType<typeof getServiceClient>,
  id: string,
): Promise<CountryRef | null> {
  if (countryRefCache.has(id)) return countryRefCache.get(id)!
  const { data } = await supabase
    .from('countries')
    .select('code')
    .eq('id', id)
    .maybeSingle()
  const ref = data?.code ? { code: String(data.code).toUpperCase() } : null
  countryRefCache.set(id, ref)
  return ref
}

// country_id is a real FK and is believed as-is. `venues.country` is free text
// that mixes ISO-2 country codes with US state / Canadian province codes (CA,
// DE, OR, ME…), so it is NEVER upper()'d into an ISO code here — it goes
// through resolve_country_from_text, which demands city corroboration for an
// ambiguous code and returns NULL rather than guessing (20260807100200).
async function resolveVenueCountry(
  supabase: ReturnType<typeof getServiceClient>,
  v: GeoVenue,
): Promise<CountryRef | null> {
  if (v.country_id) return await countryRefById(supabase, v.country_id)
  const txt = v.country?.trim()
  if (!txt) return null
  const { data } = await supabase.rpc('resolve_country_from_text', { p_country: txt, p_city: v.city })
  if (!data || typeof data !== 'string') return null
  return await countryRefById(supabase, data)
}

interface ForwardOutcome {
  ok: boolean
  reason?: string
  query?: string
  hit?: NominatimResult
  lat?: number
  lon?: number
  country?: CountryRef | null
}

// A geocoder that could not be reached has not answered. These rows are retried,
// never stamped as refused — burning a venue on a 403 or a timeout is how the
// forward cron spent 13 days "succeeding" against a blocked Nominatim.
function isTransportFailure(reason?: string | null): reason is string {
  return !!reason && (reason.startsWith('nominatim_error') || reason.startsWith('photon_error'))
}

async function photonSearch(q: string): Promise<PhotonFeature[]> {
  const res = await photonSearchRaw(q, { caller: CALLER, limit: 10 })
  photonUpstream = res.upstream
  if (!res.ok) throw new Error(`photon_error_${res.status || res.reason}`)
  return (res.data?.features ?? []) as PhotonFeature[]
}

/**
 * What the row already knows about where it is, for anchorContradicts: its
 * linked city's centre and the point centroid_repair nulled. A failed city read
 * throws rather than returning no anchor, because no anchor means unguarded.
 *
 * Only the FILL paths (forward, single venue) pass anchors. forward_repair and
 * forward_audit deliberately do not: their rows already have coordinates, and
 * city_id is usually derived from the very coordinates under test, so a city
 * anchor would refuse every correct repair.
 */
async function venueAnchors(
  supabase: ReturnType<typeof getServiceClient>,
  v: { city_id?: string | null; enrichment_status?: Record<string, unknown> | null },
): Promise<GeoAnchor[]> {
  const anchors: GeoAnchor[] = []
  if (v.city_id) {
    const { data, error } = await supabase
      .from('cities').select('latitude, longitude').eq('id', v.city_id).maybeSingle()
    if (error) throw error
    const a = cityAnchor(data)
    if (a) anchors.push(a)
  }
  const prior = centroidRepairAnchor(v.enrichment_status)
  if (prior) anchors.push(prior)
  return anchors
}

async function forwardGeocode(
  supabase: ReturnType<typeof getServiceClient>,
  v: GeoVenue,
  anchors: GeoAnchor[] = [],
): Promise<ForwardOutcome> {
  const country = await resolveVenueCountry(supabase, v)
  if (!hasLocalityContext(v)) {
    return { ok: false, reason: 'insufficient_context', country }
  }

  const queries = [buildForwardQuery(v, true)]
  // Dropping the postcode from the free-text q is a RECALL retry, not a
  // loosening: the postal guard below still runs against whatever comes back.
  const loose = buildForwardQuery(v, false)
  if (loose !== queries[0]) queries.push(loose)

  let lastReason = 'no_results'
  let sent = 0

  for (const q of queries) {
    if (sent > 0) await photonPause()
    sent++
    // Photon, not Nominatim: public Nominatim has answered 403 to the edge
    // egress since 2026-09-24. Photon has no country filter, so limit=10 and
    // the country guard below does the filtering. The top hit is not
    // privileged, it is the first CANDIDATE. No `lang`: local names, because
    // the row's own address is written in the local language.
    let features: PhotonFeature[]
    try {
      features = await photonSearch(q)
    } catch (e) {
      const msg = (e as Error).message
      return { ok: false, reason: msg.startsWith('photon_error') ? msg : `photon_error_${msg}`, query: q, country }
    }
    if (!features.length) continue

    for (const f of features) {
      const hit = photonToNominatim(f)
      const lat = hit.lat ? parseFloat(hit.lat) : NaN
      const lon = hit.lon ? parseFloat(hit.lon) : NaN
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue
      if (countryContradicts(country?.code ?? null, hit.address?.country_code ?? null)) {
        lastReason = `country_mismatch:${(hit.address?.country_code || '?').toUpperCase()}_vs_${country?.code}`
        continue
      }
      if (postalContradicts(v.postal_code, hit.address?.postcode ?? null)) {
        lastReason = `postal_mismatch:${hit.address?.postcode || '?'}_vs_${v.postal_code}`
        continue
      }
      // A settlement-level hit is in the right city and the right country, so
      // both guards above pass it — and it is a centroid, which this codebase
      // has already decided is worse than NULL.
      if (isLocalityFallback(hit)) {
        lastReason = `locality_fallback:${hit.addresstype || hit.class || '?'}`
        continue
      }
      // Photon is fuzzy where Nominatim was exact: these two refuse the
      // "nearest-looking neighbour" answers (2525 for 2496; Stege for Vordingborg).
      if (houseNumberContradicts(v.address, hit.housenumber)) {
        lastReason = `housenumber_mismatch:${hit.housenumber || 'none'}`
        continue
      }
      if (placeContradicts(v, hit.place_names)) {
        lastReason = `place_mismatch:${hit.place_names[0] || '?'}`
        continue
      }
      // The text guards cannot see a same-name town (Soledade, PB vs Soledade,
      // RS). The hit must land near the row's own city or its pre-repair point.
      const anchor = anchorContradicts(anchors, lat, lon)
      if (anchor.contradicts) {
        lastReason = `far_from_anchor:${Math.round(anchor.km!)}km`
        continue
      }
      return { ok: true, hit: hit as NominatimResult, lat, lon, query: q, country }
    }
  }

  return { ok: false, reason: lastReason, query: queries[queries.length - 1], country }
}

// ── Repair sweep: rewrite a coordinate only when it is provably wrong ────────
//
// Distinct from forward_audit, which measures and writes nothing. This one
// writes, so every rule below is about NOT writing.
//
// The audit found the wrong-coordinate rate is ~16% of verifiable rows, and it
// also found that the 1-25 km band cannot be adjudicated from the data we have.
// All three of these live in it:
//
//   Dunkin'/Haffner's  4.9 km  a genuinely wrong town (Chelmsford vs Westford)
//   Massamara          1.4 km  a street MIDPOINT vs a precise stored venue pin
//   Zamboanga Electric 4.8 km  a wrong BUSINESS on the right road ("Toyota …")
//
// Rewriting the second replaces a good pin with a worse one and rewriting the
// third moves a venue to an unrelated company. So the near band is flagged for
// a human and never auto-written; only the far band is repaired.

const REPAIR_MIN_KM = 25   // below this a difference can be precision, not error
const REPAIR_AGREE_KM = 1

// A repair needs a SECOND, independent signal beyond "the new answer is far
// from the old one" — the same rule as the same-name city work. Passing the
// postal guard is not enough, because that guard passes on ABSENCE of a
// postcode; here the postcode must actually match, or the returned locality
// must be the row's own city.
function repairCorroboration(v: GeoVenue, hit: NominatimResult): string | null {
  const rowPc = normPostal(v.postal_code)
  const hitPc = normPostal(hit.address?.postcode)
  if (rowPc && hitPc && rowPc.slice(0, 4) === hitPc.slice(0, 4)) return 'postcode'
  const rowCity = (v.city || '').trim().toLowerCase()
  const hitCity = (extractCity(hit.address || {}) || '').trim().toLowerCase()
  if (rowCity && hitCity && (rowCity === hitCity || rowCity.includes(hitCity) || hitCity.includes(rowCity))) {
    return 'city'
  }
  return null
}

async function processForwardRepair(
  supabase: ReturnType<typeof getServiceClient>,
  batchSize: number,
  dryRun: boolean,
  onlyIds: string[] | null = null,
): Promise<Record<string, unknown>> {
  // Resumable by STAMP, not by offset: every row examined gets
  // enrichment_status.geocode.verified_at, so the pool drains and a re-run is
  // idempotent. An offset cursor would re-walk repaired rows and, worse, would
  // silently stall the moment the window filled with rows the sweep skips —
  // the same starvation that pinned cities_due_for_refresh to 545 shells.
  let q = supabase
    .from('venues')
    .select('id, name, address, city, postal_code, country, country_id, city_id, latitude, longitude, enrichment_status')
    .is('duplicate_of_id', null)
    .not('address', 'is', null)
    .neq('address', '')
    .not('address', 'like', '%,%')
    .not('latitude', 'is', null)
    .not('longitude', 'is', null)
    .filter('enrichment_status->geocode->>verified_at', 'is', null)
  // `geocode_attempted` scopes the UNTARGETED sweep to rows a geocoder produced
  // — the population this mode was built to re-verify. It stays on for the cron.
  //
  // With an explicit `ids` list the caller has already selected the rows, and
  // for a coordinate the boundary authority has PROVEN to be in the wrong
  // country the provenance is irrelevant: a bad coordinate is bad whether a
  // geocoder or an importer wrote it. 122 of the 258 remaining mismatches carry
  // geocode_attempted=false and are unreachable otherwise. Dropping the filter
  // globally instead would silently widen the nightly job's pool, so it is
  // conditional on the targeting flag rather than removed.
  if (!onlyIds?.length) q = q.eq('geocode_attempted', true)
  if (onlyIds?.length) q = q.in('id', onlyIds)
  const { data: rows, error } = await q.order('id').limit(batchSize * 3)

  if (error) throw error
  if (!rows?.length) return { done: true, examined: 0, remaining: 0 }

  // `not.like.%,%` is expressible in PostgREST; the "no 4+ digit run" half of
  // isBareStreetAddress is not. Those rows are stamped out_of_scope rather than
  // left unstamped — an unstamped skip would be re-fetched forever and the
  // sweep would stop making progress once the window filled with them.
  const outOfScope = rows.filter(r => !isBareStreetAddress(r.address!))
  for (const r of outOfScope.slice(0, batchSize)) {
    if (dryRun) continue
    await supabase.from('venues').update({
      enrichment_status: stampGeocode(r.enrichment_status, {
        state: 'out_of_scope', verified_at: new Date().toISOString(),
      }),
    }).eq('id', r.id)
  }

  const batch = rows.filter(r => isBareStreetAddress(r.address!)).slice(0, batchSize)
  const startedAt = Date.now()
  const counts = { examined: 0, agreed: 0, repaired: 0, flagged: 0, unverifiable: 0, skipped_uncorroborated: 0 }
  const repairs: Record<string, unknown>[] = []

  for (const v of batch) {
    if (Date.now() - startedAt > MAX_RUN_MS) break
    counts.examined++

    const stored: [number, number] = [Number(v.latitude), Number(v.longitude)]
    const outcome = await forwardGeocode(supabase, v as GeoVenue)
    const now = new Date().toISOString()

    if (!outcome.ok) {
      counts.unverifiable++
      if (!dryRun) {
        await supabase.from('venues').update({
          enrichment_status: stampGeocode(v.enrichment_status, {
            state: 'unverifiable', reason: outcome.reason, verified_at: now,
          }),
        }).eq('id', v.id)
      }
      await photonPause()
      continue
    }

    const km = haversineKm(stored[0], stored[1], outcome.lat!, outcome.lon!)
    const corroboration = repairCorroboration(v as GeoVenue, outcome.hit!)

    let state: string
    const patch: Record<string, unknown> = {}

    if (km < REPAIR_AGREE_KM) {
      state = 'verified'
      counts.agreed++
    } else if (km >= REPAIR_MIN_KM && corroboration) {
      state = 'repaired'
      counts.repaired++
      patch.latitude = outcome.lat
      patch.longitude = outcome.lon
      repairs.push({
        id: v.id, name: v.name, km: Math.round(km * 10) / 10,
        from: stored, to: [outcome.lat, outcome.lon],
        corroborated_by: corroboration, hit: outcome.hit!.display_name?.slice(0, 80),
      })
    } else {
      // Far but uncorroborated, or inside the unadjudicable near band. Raise
      // needs_attention and leave the coordinate exactly as it is.
      state = km >= REPAIR_MIN_KM ? 'review_uncorroborated' : 'review_near'
      if (km >= REPAIR_MIN_KM) counts.skipped_uncorroborated++
      else counts.flagged++
      patch.needs_attention = true
    }

    patch.enrichment_status = stampGeocode(v.enrichment_status, {
      state,
      verified_at: now,
      km: Math.round(km * 10) / 10,
      query: outcome.query,
      hit_type: outcome.hit!.addresstype || outcome.hit!.class,
      corroborated_by: corroboration,
      ...(state === 'repaired' ? { previous: stored } : {}),
    })

    if (!dryRun) await supabase.from('venues').update(patch).eq('id', v.id)
    await photonPause()
  }

  const { count } = await supabase
    .from('venues')
    .select('id', { count: 'exact', head: true })
    .is('duplicate_of_id', null)
    .eq('geocode_attempted', true)
    .not('address', 'is', null)
    .neq('address', '')
    .not('address', 'like', '%,%')
    .not('latitude', 'is', null)
    .not('longitude', 'is', null)
    .filter('enrichment_status->geocode->>verified_at', 'is', null)

  return {
    dry_run: dryRun,
    ...counts,
    out_of_scope_stamped: dryRun ? 0 : outOfScope.slice(0, batchSize).length,
    remaining: count ?? 0,
    repairs,
  }
}

// ── Reverse geocode: coords → city ──────────────────────────────────────────
//
// The work list and the write both live in SQL (99991791394382):
//   venues_due_for_reverse_city — visit-once: a venue leaves the list only when
//     it carries enrichment_status.reverse_city, written on a DEFINITIVE outcome.
//   venue_apply_reverse_city    — links the city only if it is live, within
//     100 km of the venue and in the venue's own country; records why otherwise.
// A transport error (429, 5xx, network) writes nothing and ends the batch, so
// "the geocoder was unreachable" is never stamped as "the geocoder had no city".
// The old loop selected `city_id is null order by id` with no visit record and
// re-asked every unplaceable venue on every run, and linked whatever city the
// resolver returned without comparing it to the coordinates that asked.
//
// It asks PHOTON, not Nominatim. Measured 2026-10-07: public Nominatim answers
// 403 to every request from the edge-function egress (since 2026-09-24 — the
// forward cron has been 100% 403 for 13 days while booking `success`), while the
// same request from the database egress answers 200. Photon (OSM data, same
// place hierarchy) is reachable from the edge and already serves the postal
// queue. A 403/429/5xx is still a transport error: it ends the batch unstamped.

interface PhotonPlace { city: string | null; countryCode: string | null }

// Photon names the municipality in `city`; for a feature that IS a settlement
// it is `name` with type city/town/village. `district`/`locality` are parts of a
// city and are never used — they are what turns a Recoleta venue into "Balvanera".
async function photonReverseCity(lat: number, lon: number): Promise<PhotonPlace> {
  const res = await photonReverseRaw(lat, lon, { caller: CALLER, lang: 'en' })
  photonUpstream = res.upstream
  if (res.status === 0) throw new Error(`photon_${res.reason}`)
  if (!res.ok) throw new Error(`photon_${res.status}`)
  const p = (res.data?.features?.[0]?.properties ?? {}) as Record<string, string>
  const settlement = ['city', 'town', 'village'].includes(p.type ?? '') ? p.name : undefined
  const label = (p.city || settlement || '').trim()
  return {
    // Wrapper-free, so the venue's text `city` reads "Heraklion", not
    // "Heraklion Municipal Unit". matchCity classifies again; that is idempotent.
    city: label ? classifyGeocodedCityName(label).name : null,
    countryCode: p.countrycode ? p.countrycode.toUpperCase() : null,
  }
}

async function processReverse(
  supabase: ReturnType<typeof getServiceClient>,
  batchSize: number,
): Promise<{ results: VenueResult[]; remaining: number }> {
  const startedAt = Date.now()
  const { data: venues, error } = await supabase.rpc('venues_due_for_reverse_city', { p_limit: batchSize })
  if (error) throw error
  const rows = (venues ?? []) as Array<{ id: string; latitude: number; longitude: number }>
  if (!rows.length) return { results: [], remaining: 0 }

  const results: VenueResult[] = []

  for (const venue of rows) {
    if (Date.now() - startedAt > MAX_RUN_MS) break
    let transportError: string | null = null
    try {
      const { city: cityName, countryCode } = await photonReverseCity(Number(venue.latitude), Number(venue.longitude))
      const cityMatch = cityName
        ? await matchCity(supabase, cityName, countryCode, { lat: Number(venue.latitude), lon: Number(venue.longitude) }, 'photon-geocode', venue.id)
        : null
      const { data: status, error: applyErr } = await supabase.rpc('venue_apply_reverse_city', {
        p_venue_id: venue.id,
        p_city_name: cityName,
        p_city_id: cityMatch?.id ?? null,
        p_country_code: countryCode,
      })
      if (applyErr) throw applyErr
      results.push({ id: venue.id, status: String(status), city_name: cityName || undefined, city_id: cityMatch?.id })
    } catch (err) {
      transportError = `error: ${(err as Error).message}`
    }
    if (transportError) {
      results.push({ id: venue.id, status: transportError })
      break
    }
    await photonPause()
  }

  const { count } = await supabase
    .from('venues')
    .select('id', { count: 'exact', head: true })
    .is('city_id', null)
    .is('duplicate_of_id', null)
    .is('closed_at', null)
    .not('latitude', 'is', null)
    .is('enrichment_status->reverse_city', null)

  return { results, remaining: count ?? 0 }
}

// ── Forward geocode: address → coords + city ────────────────────────────────

function isUsableAddress(address: string, name: string): boolean {
  // Skip addresses that are just the venue name repeated, or too short
  const a = address.trim().toLowerCase()
  const n = name.trim().toLowerCase()
  if (a === n) return false
  if (a.length < 5) return false
  // Must contain at least a comma or number (looks like a real address)
  if (!a.includes(',') && !/\d/.test(a) && a.split(/\s+/).length < 3) return false
  return true
}

async function processForward(
  supabase: ReturnType<typeof getServiceClient>,
  batchSize: number,
): Promise<{ results: VenueResult[]; remaining: number }> {
  // Venues with a usable address but no coordinates, not yet attempted.
  //
  // The `city_id IS NULL` filter was REMOVED. It made this pass unreachable for
  // exactly the rows the centroid repair produces: a venue that already has a
  // city_id but whose coordinates were nulled because they were a city-centroid
  // placeholder. Those rows have a real street address and are the most
  // recoverable population there is, and the filter would have stranded ~3,277
  // of them at NULL permanently — a worse state than the wrong pin they had.
  //
  // Nothing downstream depended on the exclusion: the pass fills coordinates
  // (and city_id only when absent), so a row that already has a city simply
  // keeps it.
  const { data: venues, error } = await supabase
    .from('venues')
    .select('id, name, address, city, postal_code, country, country_id, city_id, enrichment_status')
    .is('duplicate_of_id', null)
    .or('latitude.is.null,longitude.is.null')
    .not('address', 'is', null)
    .neq('address', '')
    .or('geocode_attempted.is.null,geocode_attempted.eq.false')
    .order('id')
    .limit(batchSize * 2) // fetch extra since we skip bad addresses

  if (error) throw error
  if (!venues?.length) return { results: [], remaining: 0 }

  // Filter to usable addresses
  const usable = venues.filter(v => isUsableAddress(v.address!, v.name))
  const batch = usable.slice(0, batchSize)

  // Mark skipped venues so we don't re-fetch them (null out address for junk ones)
  const skipped = venues.filter(v => !isUsableAddress(v.address!, v.name))
  if (skipped.length > 0) {
    // Set a geocode_skipped flag via city field marker so we don't loop
    for (const v of skipped) {
      await supabase.from('venues').update({
        geocode_attempted: true,
        updated_at: new Date().toISOString(),
      }).eq('id', v.id)
    }
  }

  // Mirrors the selection above — including the dropped city_id filter. A
  // count computed over a narrower set than the one being drained reports a
  // backlog that never shrinks.
  const { count } = await supabase
    .from('venues')
    .select('id', { count: 'exact', head: true })
    .is('duplicate_of_id', null)
    .or('latitude.is.null,longitude.is.null')
    .not('address', 'is', null)
    .neq('address', '')
    .or('geocode_attempted.is.null,geocode_attempted.eq.false')

  if (!batch.length) return { results: [], remaining: count || 0 }

  const results: VenueResult[] = []
  const startedAt = Date.now()

  for (const venue of batch) {
    // The cron calls this with timeout_milliseconds := 55000. A row can now
    // cost two Nominatim requests instead of one, so stop on a deadline and
    // let the next tick resume rather than losing the whole batch's writes.
    if (Date.now() - startedAt > MAX_RUN_MS) break

    try {
      const outcome = await forwardGeocode(supabase, venue as GeoVenue, await venueAnchors(supabase, venue))

      if (!outcome.ok && isTransportFailure(outcome.reason)) {
        // Transport failure, not an answer. Leave geocode_attempted alone so
        // the row is retried — marking it would burn a venue on a 503.
        results.push({ id: venue.id, status: outcome.reason })
        await photonPause()
        continue
      }

      if (!outcome.ok) {
        // Refusal path. geocode_attempted is set so the row leaves the queue,
        // but latitude/longitude/city_id stay NULL and the reason is recorded.
        // Deliberately does NOT touch latitude/longitude: trg_venue_geocode is
        // AFTER UPDATE OF latitude, longitude, address, so naming those columns
        // in a no-op write re-enters this function.
        await supabase.from('venues').update({
          geocode_attempted: true,
          enrichment_status: stampGeocode(venue.enrichment_status, {
            state: 'rejected',
            reason: outcome.reason,
            query: outcome.query,
          }),
          updated_at: new Date().toISOString(),
        }).eq('id', venue.id)
        results.push({
          id: venue.id,
          status: outcome.reason === 'no_results' ? 'no_results' : `rejected_${outcome.reason}`,
        })
        await photonPause()
        continue
      }

      const hit = outcome.hit!
      const lat = outcome.lat!
      const lon = outcome.lon!
      const addr = hit.address
      const cityName = addr ? extractCity(addr) : null
      const countryCode = addr?.country_code?.toUpperCase() || null

      const update: Record<string, unknown> = {
        geocode_attempted: true,
        updated_at: new Date().toISOString(),
        enrichment_status: stampGeocode(venue.enrichment_status, {
          state: 'accepted',
          query: outcome.query,
          postcode: addr?.postcode ?? null,
          country_code: countryCode,
        }),
      }

      // Set coordinates — validated against the row before we get here.
      update.latitude = lat
      update.longitude = lon

      // Set city
      if (cityName) {
        if (!venue.city) update.city = cityName
        const fwdCoords = (lat && lon) ? { lat, lon } : null
        const cityMatch = await matchCity(supabase, cityName, countryCode, fwdCoords, 'photon-geocode', venue.id)
        if (cityMatch) {
          // Only ever FILL a missing city — never re-link one that exists.
          // This pass now also sees venues that already have a city_id (their
          // coordinates were nulled by the centroid repair), and re-resolving
          // a city by NAME is how Portland ME becomes Portland OR. The venue's
          // existing link is the better evidence; the geocoder is here for the
          // coordinates.
          if (!venue.city_id) update.city_id = cityMatch.id
          if (!venue.country_id) update.country_id = cityMatch.country_id
        }
      }

      // Set country
      if (!venue.country_id && countryCode) {
        const cid = await resolveCountryId(supabase, countryCode)
        if (cid) update.country_id = cid
      }
      if (!venue.country && countryCode) update.country = countryCode

      await supabase.from('venues').update(update).eq('id', venue.id)
      results.push({
        id: venue.id,
        // An accepted outcome always carries coordinates now — a hit with no
        // usable lat/lon is skipped as a candidate inside forwardGeocode — so
        // the old 'geocoded_no_city_match' / 'no_useful_data' arms are gone.
        status: update.city_id ? 'matched' : 'coords_filled',
        city_name: cityName || undefined,
        city_id: update.city_id as string | undefined,
      })
    } catch (err) {
      results.push({ id: venue.id, status: `error: ${(err as Error).message}` })
    }
    await photonPause()
  }

  return { results, remaining: (count || 0) - results.length }
}

// ── Forward audit: report the blast radius, write NOTHING ───────────────────
//
// 3,588 live venues carry geocode_attempted=true with an address holding
// neither a postal code nor a comma — i.e. they went through the old bare-street
// query. Some fraction of them are somewhere else entirely.
//
// This mode re-asks the corrected question and compares against the STORED
// coordinates. It is deliberately read-only: a large disagreement rate is a
// finding to surface, not a batch to auto-apply, and re-geocoding blind would
// also re-enter trg_venue_geocode on every row it touched.
//   { "mode": "forward_audit", "batch_size": 25, "offset": 0 }

interface AuditRow {
  id: string
  name: string
  address: string
  row_city: string | null
  row_postal: string | null
  stored: [number, number]
  regeocoded?: [number, number]
  // What the corrected query actually resolved to. Without these a
  // disagreement is unjudgeable: the question is never "did the number move"
  // but "which of the two is the venue's town".
  hit?: string
  hit_type?: string
  distance_km?: number
  verdict: string
  reason?: string
}

async function processForwardAudit(
  supabase: ReturnType<typeof getServiceClient>,
  batchSize: number,
  offset: number,
): Promise<Record<string, unknown>> {
  const { data: venues, error } = await supabase
    .from('venues')
    .select('id, name, address, city, postal_code, country, country_id, latitude, longitude')
    .is('duplicate_of_id', null)
    .eq('geocode_attempted', true)
    .not('address', 'is', null)
    .neq('address', '')
    .not('latitude', 'is', null)
    .not('longitude', 'is', null)
    .order('id')
    .range(offset, offset + batchSize * 4 - 1)

  if (error) throw error

  const scanned = venues?.length ?? 0
  const suspect = (venues ?? []).filter(v => isBareStreetAddress(v.address!)).slice(0, batchSize)

  const rows: AuditRow[] = []
  const startedAt = Date.now()
  let consumed = 0

  for (const v of suspect) {
    if (Date.now() - startedAt > MAX_RUN_MS) break
    consumed++
    const stored: [number, number] = [Number(v.latitude), Number(v.longitude)]
    const outcome = await forwardGeocode(supabase, v as GeoVenue)

    const base = {
      id: v.id,
      name: v.name,
      address: v.address!,
      row_city: v.city,
      row_postal: v.postal_code,
      stored,
    }

    if (!outcome.ok) {
      rows.push({ ...base, verdict: 'unverifiable', reason: outcome.reason })
    } else {
      const km = haversineKm(stored[0], stored[1], outcome.lat!, outcome.lon!)
      rows.push({
        ...base,
        regeocoded: [outcome.lat!, outcome.lon!],
        hit: outcome.hit!.display_name?.slice(0, 90),
        hit_type: outcome.hit!.addresstype || outcome.hit!.class,
        distance_km: Math.round(km * 10) / 10,
        verdict: km < 1 ? 'agrees' : km < 25 ? 'disagrees_near' : 'disagrees_far',
      })
    }
    await photonPause()
  }

  const by = (verdict: string) => rows.filter(r => r.verdict === verdict).length
  return {
    scanned,
    suspect_in_window: (venues ?? []).filter(v => isBareStreetAddress(v.address!)).length,
    checked: rows.length,
    agrees: by('agrees'),
    disagrees_near: by('disagrees_near'),
    disagrees_far: by('disagrees_far'),
    unverifiable: by('unverifiable'),
    next_offset: offset + (consumed >= suspect.length ? scanned : 0),
    worst: rows
      .filter(r => r.distance_km !== undefined)
      .sort((a, b) => (b.distance_km || 0) - (a.distance_km || 0))
      .slice(0, 20),
    note: 'read-only — nothing was written',
  }
}

// ── Single venue (trigger mode) ────────────────────────────────────────────

async function processSingleVenue(
  supabase: ReturnType<typeof getServiceClient>,
  venueId: string,
): Promise<{ venue_id: string; status: string; city_name?: string; city_id?: string }> {
  const { data: venue, error } = await supabase
    .from('venues')
    .select('id, name, address, latitude, longitude, city, postal_code, country, country_id, city_id, enrichment_status')
    .eq('id', venueId)
    .single()

  if (error || !venue) return { venue_id: venueId, status: 'not_found' }
  if (venue.city_id) return { venue_id: venueId, status: 'already_has_city_id' }

  const hasCoords = venue.latitude && venue.longitude && venue.latitude !== 0 && venue.longitude !== 0
  const hasAddress = venue.address && isUsableAddress(venue.address, venue.name)

  if (!hasCoords && !hasAddress) return { venue_id: venueId, status: 'no_geocodable_data' }

  try {
    let nominatimData: NominatimResult | null = null

    if (hasCoords) {
      const url = `${NOMINATIM_BASE}/reverse?format=json&lat=${venue.latitude}&lon=${venue.longitude}&zoom=10&addressdetails=1`
      const res = await fetch(url, { headers: nominatimHeaders() })
      if (res.ok) nominatimData = await res.json() as NominatimResult
    } else if (hasAddress) {
      // Same guarded path as the batch pass. This is the call site that fired
      // from trg_venue_geocode 1.1s after the eventfrog commit and replaced a
      // correct Arnsberg row with Oberhausen's coordinates and city_id.
      const outcome = await forwardGeocode(supabase, venue as GeoVenue, await venueAnchors(supabase, venue))
      if (outcome.ok) {
        nominatimData = outcome.hit!
      } else if (isTransportFailure(outcome.reason)) {
        return { venue_id: venueId, status: outcome.reason }
      } else {
        await supabase.from('venues').update({
          geocode_attempted: true,
          enrichment_status: stampGeocode(venue.enrichment_status, {
            state: 'rejected',
            reason: outcome.reason,
            query: outcome.query,
          }),
          updated_at: new Date().toISOString(),
        }).eq('id', venue.id)
        return { venue_id: venueId, status: `rejected_${outcome.reason}` }
      }
    }

    if (!nominatimData?.address) return { venue_id: venueId, status: 'no_nominatim_result' }

    const cityName = extractCity(nominatimData.address)
    const countryCode = nominatimData.address.country_code?.toUpperCase() || null
    const update: Record<string, unknown> = { geocode_attempted: true, updated_at: new Date().toISOString() }

    // Set coords from forward geocode
    if (!hasCoords && nominatimData.lat && nominatimData.lon) {
      const lat = parseFloat(nominatimData.lat)
      const lon = parseFloat(nominatimData.lon)
      if (lat !== 0 && lon !== 0) { update.latitude = lat; update.longitude = lon }
    }

    if (cityName) {
      if (!venue.city) update.city = cityName
      const venueCoords = hasCoords
        ? { lat: Number(venue.latitude), lon: Number(venue.longitude) }
        : (nominatimData.lat && nominatimData.lon ? { lat: parseFloat(nominatimData.lat), lon: parseFloat(nominatimData.lon) } : null)
      const cityMatch = await matchCity(supabase, cityName, countryCode, venueCoords,
        hasCoords ? 'nominatim-geocode' : 'photon-geocode', venue.id)
      if (cityMatch) {
        update.city_id = cityMatch.id
        if (!venue.country_id) update.country_id = cityMatch.country_id
      }
    }

    if (!venue.country_id && countryCode) {
      const cid = await resolveCountryId(supabase, countryCode)
      if (cid) update.country_id = cid
    }
    if (!venue.country && countryCode) update.country = countryCode

    const { error: updateErr } = await supabase.from('venues').update(update).eq('id', venue.id)
    if (updateErr) {
      console.error('Venue update failed:', updateErr)
      return { venue_id: venueId, status: `update_error: ${updateErr.message}` }
    }

    return {
      venue_id: venueId,
      status: update.city_id ? 'matched' : cityName ? 'geocoded_no_city_match' : 'no_city_in_response',
      city_name: cityName || undefined,
      city_id: update.city_id as string | undefined,
    }
  } catch (err) {
    return { venue_id: venueId, status: `error: ${(err as Error).message}` }
  }
}

// ── Single event (trigger mode) ────────────────────────────────────────────

async function processSingleEvent(
  supabase: ReturnType<typeof getServiceClient>,
  eventId: string,
): Promise<{ event_id: string; status: string; city_name?: string; city_id?: string }> {
  const { data: event, error } = await supabase
    .from('events')
    .select('id, title, venue_id, latitude, longitude, city_id, country_id')
    .eq('id', eventId)
    .single()

  if (error || !event) return { event_id: eventId, status: 'not_found' }
  if (event.city_id) return { event_id: eventId, status: 'already_has_city_id' }

  // Try inheriting from venue first
  if (event.venue_id) {
    const { data: venue } = await supabase
      .from('venues')
      .select('city_id, country_id')
      .eq('id', event.venue_id)
      .single()
    if (venue?.city_id) {
      const upd: Record<string, unknown> = { city_id: venue.city_id, updated_at: new Date().toISOString() }
      if (!event.country_id && venue.country_id) upd.country_id = venue.country_id
      const { error: updateErr } = await supabase.from('events').update(upd).eq('id', event.id)
      if (updateErr) return { event_id: eventId, status: `update_error: ${updateErr.message}` }
      return { event_id: eventId, status: 'inherited_from_venue', city_id: venue.city_id }
    }
  }

  // Fall back to Nominatim reverse geocode
  const hasCoords = event.latitude && event.longitude && event.latitude !== 0 && event.longitude !== 0
  if (!hasCoords) return { event_id: eventId, status: 'no_geocodable_data' }

  try {
    const url = `${NOMINATIM_BASE}/reverse?format=json&lat=${event.latitude}&lon=${event.longitude}&zoom=10&addressdetails=1`
    const res = await fetch(url, { headers: nominatimHeaders() })
    if (!res.ok) return { event_id: eventId, status: `nominatim_error_${res.status}` }

    const data = await res.json() as NominatimResult
    if (!data.address) return { event_id: eventId, status: 'no_nominatim_result' }

    const cityName = extractCity(data.address)
    const countryCode = data.address.country_code?.toUpperCase() || null
    const update: Record<string, unknown> = { updated_at: new Date().toISOString() }

    if (cityName) {
      const eventCoords = { lat: Number(event.latitude), lon: Number(event.longitude) }
      const cityMatch = await matchCity(supabase, cityName, countryCode, eventCoords, 'nominatim-geocode')
      if (cityMatch) {
        update.city_id = cityMatch.id
        if (!event.country_id) update.country_id = cityMatch.country_id
      }
    }

    if (!event.country_id && !update.country_id && countryCode) {
      const cid = await resolveCountryId(supabase, countryCode)
      if (cid) update.country_id = cid
    }

    if (Object.keys(update).length > 1) {
      const { error: updateErr } = await supabase.from('events').update(update).eq('id', event.id)
      if (updateErr) return { event_id: eventId, status: `update_error: ${updateErr.message}` }
    }

    return {
      event_id: eventId,
      status: update.city_id ? 'matched' : cityName ? 'geocoded_no_city_match' : 'no_city_in_response',
      city_name: cityName || undefined,
      city_id: update.city_id as string | undefined,
    }
  } catch (err) {
    return { event_id: eventId, status: `error: ${(err as Error).message}` }
  }
}

// ── Handler ─────────────────────────────────────────────────────────────────

// ── Postal queue drain: coords → state + postal_code ────────────────────────
//
// Deliberately NOT folded into processReverse/processForward. Those two speak
// Nominatim and their matchCity() auto-create path is tuned to Nominatim's
// address.{city,town,village,municipality} shape; they are also load-bearing for
// trg_venue_geocode / trg_event_geocode. Photon has a different response shape
// (features[0].properties.{state,postcode,countrycode}) and this drain has
// different failure semantics (retry with backoff, park after 4 attempts), so it
// gets its own client.
//
// `state` is normally derived from cities.region_name by the
// derive_entity_geo_address trigger and never reaches here. This fills the
// residue: rows whose city has no region, or which have no city link at all.

// pg_net stops waiting after 120 seconds. Leave room for database writes and
// lease release even when Photon has a slow tail; unstarted rows stay queued.
const POSTAL_REVERSE_TIMEOUT_MS = 15_000
const POSTAL_RUN_BUDGET_MS = 90_000

// The attempt ceiling at which a row is "parked": the drain stops selecting it
// and run_geo_address_enqueue_backlog stops counting it towards queue depth.
// Must stay in step with the `attempts < 4` in that function (migration
// 20270301100500).
const PARK_ATTEMPTS = 4

const QUEUE_TABLES: Record<string, string> = {
  venue: 'venues',
  event: 'events',
  hotel: 'hotels',
  organization: 'organizations',
}

interface PhotonReverse { state: string | null; postcode: string | null; countrycode: string | null }

async function photonReverse(lat: number, lon: number): Promise<PhotonReverse | null> {
  // &lang=en is REQUIRED — without it the same region comes back as "Bayern"
  // for some rows and "Bavaria" for others and the values will not group.
  const res = await photonReverseRaw(lat, lon, {
    caller: CALLER, lang: 'en', signal: AbortSignal.timeout(POSTAL_REVERSE_TIMEOUT_MS),
  })
  photonUpstream = res.upstream
  if (res.status === 429) throw new Error('photon_rate_limited')
  if (res.status === 0) throw new Error(`photon_${res.reason}`)
  if (!res.ok) throw new Error(`photon_${res.status}`)
  const p = (res.data?.features?.[0]?.properties ?? {}) as Record<string, string>
  // `state` only. Photon's `county` for Los Angeles is "Los Angeles", which is
  // not a state — never fall back to it.
  return {
    state: p.state?.trim() || null,
    postcode: p.postcode?.trim() || null,
    countrycode: p.countrycode?.trim().toUpperCase().slice(0, 2) || null,
  }
}

async function processPostalQueue(
  supabase: ReturnType<typeof getServiceClient>,
  batchSize: number,
): Promise<{ processed: number; filled: number; extras: number; parked: number; failed: number; skipped: number; remaining: number }> {
  const startedAt = Date.now()
  const { data: jobs, error } = await supabase
    .from('geo_address_queue')
    .select('entity_type, entity_id, latitude, longitude, attempts')
    .lt('attempts', PARK_ATTEMPTS)
    .lte('next_attempt_at', new Date().toISOString())
    .order('next_attempt_at')
    .limit(batchSize)

  if (error) throw error
  if (!jobs?.length) return { processed: 0, filled: 0, extras: 0, parked: 0, failed: 0, skipped: 0, remaining: 0 }

  // `filled` counts postal codes ACTUALLY written — the one thing this queue
  // exists to do. `extras` counts opportunistic state/country_id fills taken
  // from the same response. `parked` counts rows Photon has no postcode for.
  let processed = 0, filled = 0, extras = 0, parked = 0, failed = 0, skipped = 0

  for (const job of jobs) {
    if (!canStartPostalRequest(
      Date.now() - startedAt,
      POSTAL_REVERSE_TIMEOUT_MS,
      photonThrottleMs(photonUpstream),
      POSTAL_RUN_BUDGET_MS,
    )) break
    processed++
    const table = QUEUE_TABLES[job.entity_type]
    if (!table) continue

    if (job.entity_type === 'venue') {
      try {
        const result = await runVenuePostalJob({
          read: async () => {
            const { data, error } = await supabase.rpc('get_venue_reverse_postal_context', { p_venue_id: job.entity_id })
            if (error) throw error
            return data as unknown as VenuePostalContext
          },
          reverse: photonReverse,
          commit: async (snapshot, geo, providerResult) => {
            const { data, error } = await supabase.rpc('commit_venue_reverse_postal_context', {
              p_venue_id: job.entity_id, p_expected_snapshot: snapshot, p_provider_result: providerResult,
              p_postcode: geo?.postcode ?? null, p_state: geo?.state ?? null, p_country_code: geo?.countrycode ?? null,
            })
            if (error) throw error
            return data as unknown as VenuePostalResult
          },
        })
        filled += result.filled
        extras += result.extras
        if (result.action === 'parked') parked++
        else if (result.action !== 'done') skipped++
      } catch (e) {
        failed++
        const attempts = (job.attempts ?? 0) + 1
        // The error belongs only to the originally claimed queue point.
        await supabase.from('geo_address_queue').update({ attempts,
          last_error: String((e as Error).message).slice(0, 500),
          next_attempt_at: new Date(Date.now() + Math.pow(2, attempts) * 3600_000).toISOString(),
        }).eq('entity_type','venue').eq('entity_id',job.entity_id)
          .eq('latitude',job.latitude).eq('longitude',job.longitude).eq('attempts',job.attempts)
      }
      await photonPause()
      continue
    }

    try {
      const readCurrent = async () => {
        if (job.entity_type === 'event' || job.entity_type === 'organization') {
          const { data, error: readError } = await supabase.from(table)
            .select('postal_code, latitude, longitude, safety_gated, duplicate_of_id, country_id, field_provenance')
            .eq('id', job.entity_id).maybeSingle()
          if (readError) throw readError
          return data
        }
        const { data, error: readError } = await supabase.from(table)
          .select('postal_code, latitude, longitude, safety_gated, duplicate_of_id, country_id')
          .eq('id', job.entity_id).maybeSingle()
        if (readError) throw readError
        return data
      }
      const reconcileQueue = async (current: Awaited<ReturnType<typeof readCurrent>>) => {
        const action = postalQueueAction(job, current, job.entity_type)
        if (action === 'geocode') return false
        skipped++
        if (action === 'drop') {
          const { error: queueError } = await supabase.from('geo_address_queue').delete()
            .eq('entity_type', job.entity_type).eq('entity_id', job.entity_id)
          if (queueError) throw queueError
        } else if (action === 'refresh' && current) {
          const { error: queueError } = await supabase.from('geo_address_queue').update({
            latitude: current.latitude,
            longitude: current.longitude,
            next_attempt_at: new Date().toISOString(),
            last_error: null,
          }).eq('entity_type', job.entity_type).eq('entity_id', job.entity_id)
          if (queueError) throw queueError
        } else {
          // A review hold or removed coordinates must not consume a Photon call.
          // Recheck daily so a source-backed correction can resume automatically.
          const { error: queueError } = await supabase.from('geo_address_queue').update({
            next_attempt_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
            last_error: action === 'centroid_hold' ? 'city_centroid_not_postal_evidence'
              : action === 'unverified_hold' ? 'event_coordinates_without_provenance'
              : 'geography_review_hold',
          }).eq('entity_type', job.entity_type).eq('entity_id', job.entity_id)
          if (queueError) throw queueError
        }
        return true
      }

      if (await reconcileQueue(await readCurrent())) continue
      const geo = await photonReverse(Number(job.latitude), Number(job.longitude))
      // The entity may have changed during the external request. Recheck before
      // writing a postcode or parking a no-postcode result for old coordinates.
      const currentAfterReverse = await readCurrent()
      if (await reconcileQueue(currentAfterReverse)) continue

      // country_id from Photon's countrycode. This is a DIFFERENT kind of answer
      // from the free-text `country` column, which needs resolve_country_from_text's
      // corroboration because a 2-letter string there might be a US state. A
      // countrycode derived from coordinates is unambiguous, so a direct lookup
      // is correct — and it is the only way ~1,000 venues that have coordinates
      // but neither a city link nor country text can ever get a country.
      let geoCountryId: string | null = null
      if (geo?.countrycode) {
        const { data: co } = await supabase
          .from('countries')
          .select('id')
          .eq('code', geo.countrycode)
          .is('duplicate_of_id', null)
          .limit(1)
          .maybeSingle()
        geoCountryId = co?.id ?? null
      }
      if (geoCountryId && currentAfterReverse?.country_id &&
        geoCountryId !== currentAfterReverse.country_id) {
        // A coordinate/country contradiction needs review, not a postal code
        // copied from the other side of a border or an incorrect old pin.
        const { error: queueError } = await supabase.from('geo_address_queue').update({
          next_attempt_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
          last_error: 'reverse_country_conflict',
        }).eq('entity_type', job.entity_type).eq('entity_id', job.entity_id)
        if (queueError) throw queueError
        skipped++
        continue
      }

      // EVERY write gets its own statement with its own `is null` guard, and
      // every one is measured by `.select('id')` rather than assumed.
      //
      // PostgREST applies one filter set per update, so a shared patch lets one
      // column's guard decide another column's write: the old code filtered on
      // `is('postal_code', null)` and set `state` in the same statement, which
      // overwrote an existing state on any row that merely lacked a postcode —
      // the exact opposite of the "NULL-fill only" rule it claimed to follow.
      // Writing country_id additionally fires the derive trigger and recomputes
      // safety_gated, which is why it must only ever fill a NULL.
      const wrote = async (col: string, value: string): Promise<boolean> => {
        const { data, error: wErr } = await supabase
          .from(table)
          .update({ [col]: value })
          .eq('id', job.entity_id)
          .is(col, null)
          .eq('latitude', job.latitude)
          .eq('longitude', job.longitude)
          .eq('safety_gated', false)
          .is('duplicate_of_id', null)
          .select('id')
        if (wErr) throw new Error(wErr.message)
        return (data?.length ?? 0) > 0
      }

      const wrotePostal = geo?.postcode ? await wrote('postal_code', geo.postcode) : false
      if (geo?.postcode && !wrotePostal) {
        if (await reconcileQueue(await readCurrent())) continue
        // The guarded write did not land even though the row still appears
        // eligible. Keep the job with normal backoff rather than dropping it.
        throw new Error('postal_write_not_applied')
      }
      if (geo?.state) { if (await wrote('state', geo.state)) extras++ }
      if (geoCountryId) { if (await wrote('country_id', geoCountryId)) extras++ }

      const outcome = postalJobOutcome(geo, wrotePostal)
      if (outcome.filled) filled++

      if (outcome.disposition === 'done') {
        // Photon had a postcode for these coordinates. Either we just wrote it,
        // or the row acquired one concurrently — either way it is no longer
        // missing one, so the job is done.
        await supabase.from('geo_address_queue')
          .delete()
          .eq('entity_type', job.entity_type)
          .eq('entity_id', job.entity_id)
      } else {
        if (await reconcileQueue(await readCurrent())) continue
        // Photon answered and has NO postcode for this location (city-states,
        // micro-states, unaddressed coordinates). PARK the row — do not delete
        // it.
        //
        // Deleting was the bug. It looked safe while the queue was fed only by
        // triggers, and the old comment here even said "drop it so we never ask
        // again" — but run_geo_address_enqueue_backlog (hourly) re-selects on
        // `postal_code is null` and excludes only rows STILL IN the queue, so a
        // deleted row came straight back the next hour, forever. Measured on
        // prod 2026-09-05: 49 reported fills across two cycles moved
        // missing_postal by 0, because the reported "fills" were rows Photon
        // has no postcode for at all.
        //
        // Parking is the memory the system already understands: the drain skips
        // `attempts >= 4`, the backlog's depth budget ignores them, and its
        // per-entity arms exclude any row present in the queue. No new column
        // and no migration. `geo_address_gap_counts().queue.parked` surfaces
        // them; deleting a parked row is the deliberate way to re-offer it if a
        // better geocoder is wired up later.
        parked++
        await supabase.from('geo_address_queue')
          .update({
            attempts: PARK_ATTEMPTS,
            last_error: 'no_postal_for_coordinates',
            next_attempt_at: new Date().toISOString(),
          })
          .eq('entity_type', job.entity_type)
          .eq('entity_id', job.entity_id)
      }
    } catch (e) {
      failed++
      const attempts = (job.attempts ?? 0) + 1
      // Exponential backoff; parks at attempts >= 4 where the admin panel shows it.
      const backoffHours = Math.pow(2, attempts)
      await supabase.from('geo_address_queue')
        .update({
          attempts,
          last_error: String((e as Error).message).slice(0, 500),
          next_attempt_at: new Date(Date.now() + backoffHours * 3600_000).toISOString(),
        })
        .eq('entity_type', job.entity_type)
        .eq('entity_id', job.entity_id)
    }

    await photonPause()
  }

  const { count } = await supabase
    .from('geo_address_queue')
    .select('entity_id', { count: 'exact', head: true })
    .lt('attempts', PARK_ATTEMPTS)

  return { processed, filled, extras, parked, failed, skipped, remaining: count ?? 0 }
}

async function processPostalQueueWithLease(
  supabase: ReturnType<typeof getServiceClient>,
  batchSize: number,
) {
  const { data: claimedAt, error } = await supabase.rpc('claim_postal_geocoder_lease')
  if (error) throw error
  if (!claimedAt) return { processed: 0, filled: 0, extras: 0, parked: 0, failed: 0, skipped: 0, remaining: null, lease_busy: true }

  try {
    return await processPostalQueue(supabase, batchSize)
  } finally {
    const { error: releaseError } = await supabase.rpc('release_entity_location_lease', { p_claimed_at: claimedAt })
    // The lease has a 150-second expiry if the release fails. Keep the batch's
    // actual result and let the next scheduled run observe the busy lease.
    if (releaseError) console.error('postal geocoder lease release failed', releaseError)
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)

  try {
    const supabase = getServiceClient()
    // Fail-closed: no literal fallback secret — WEBHOOK_SECRET must be set.
    // requireAdmin returns a Response on failure, and a Response is truthy, so
    // its result must be checked with instanceof, never read as a boolean.
    if (!hasValidWebhookSecret(req, 'WEBHOOK_SECRET')) {
      const auth = await requireAdmin(req, supabase)
      if (auth instanceof Response) return auth
    }

    if (photonBatchPaused()) {
      return jsonResponse({ success: true, paused: true, reason: 'batch_provider_unavailable' }, 200, req)
    }
    const body = await req.json().catch(() => ({}))
    const mode = body.mode || 'reverse'
    const batchSize = Math.min(body.batch_size || 25, 50)
    const venueId = body.venue_id as string | undefined
    const eventId = body.event_id as string | undefined

    // Single-record mode (called from DB triggers)
    if (venueId) {
      const singleResult = await processSingleVenue(supabase, venueId)
      return jsonResponse({ success: true, mode: 'single', ...singleResult }, 200, req)
    }
    if (eventId) {
      const singleResult = await processSingleEvent(supabase, eventId)
      return jsonResponse({ success: true, mode: 'single', ...singleResult }, 200, req)
    }

    // Drain the geo_address_queue for state/postal_code. Separate from the two
    // modes below because it speaks Photon, not Nominatim, and returns its own
    // shape — see processPostalQueue.
    if (mode === 'postal') {
      const postal = await processPostalQueueWithLease(supabase, batchSize)
      return jsonResponse({ success: true, mode: 'postal', ...postal }, 200, req)
    }

    // Read-only. Reports how far the stored coordinates are from what the
    // corrected query returns; writes nothing, by design.
    if (mode === 'forward_audit') {
      const audit = await processForwardAudit(supabase, batchSize, Number(body.offset) || 0)
      return jsonResponse({ success: true, mode: 'forward_audit', ...audit }, 200, req)
    }

    // Writes. dry_run defaults to TRUE — a mode that rewrites coordinates must
    // not do so because a caller forgot a flag.
    if (mode === 'forward_repair') {
      // `ids` narrows the sweep to a caller-supplied set. The unscoped work list
      // is ~3.2k rows and public Nominatim allows 1 req/sec, so draining it to
      // reach a known-bad subset would mean hours of requests against a free
      // service for rows nobody asked about. Targeting the 126 venues the
      // containment validator flags costs ~2.5 minutes instead.
      //
      // It only ever NARROWS: every filter and guard below is unchanged, so a
      // targeted run and the nightly cron reach the same verdict for a row.
      const repair = await processForwardRepair(
        supabase,
        batchSize,
        body.dry_run !== false,
        Array.isArray(body.ids) ? (body.ids as string[]) : null,
      )
      return jsonResponse({ success: true, mode: 'forward_repair', ...repair }, 200, req)
    }

    let result: { results: VenueResult[]; remaining: number }

    switch (mode) {
      case 'reverse':
      case 'reverse_city':
        result = await processReverse(supabase, batchSize)
        break
      case 'forward':
        result = await processForward(supabase, batchSize)
        break
      default:
        return errorResponse(`Unknown mode: ${mode}. Use "reverse", "reverse_city", "forward", "forward_audit", "forward_repair" or "postal".`, 400, req)
    }

    if (!result.results.length) {
      return jsonResponse({ success: true, mode, message: 'No venues to process', processed: 0, remaining: 0 }, 200, req)
    }

    const matched = result.results.filter(r => r.status === 'matched').length
    // 'coords_filled' MUST be in this list. It is the status for a venue that
    // already had a city and got coordinates — the entire output of the centroid
    // repair — and it was added without being tallied anywhere, so the cron
    // reported `geocoded: 0` while actually filling coordinates. Measured on the
    // first live run: processed 25, matched 0, geocoded 0, skipped 12, which
    // leaves 13 rows unaccounted for and reads as "this job does nothing".
    const geocoded = result.results.filter(r => ['geocoded_no_city_match', 'coords_only', 'city_text_only', 'coords_filled'].includes(r.status)).length
    const skipped = result.results.filter(r => ['no_results', 'no_address', 'no_city_in_response', 'no_city_match', 'already_linked'].includes(r.status)).length
    const errors = result.results.filter(r => r.status.startsWith('error') || isTransportFailure(r.status)).length
    // Refusals are their OWN number, never folded into `skipped`. A row the
    // geocoder contradicted and a row the geocoder never heard of are different
    // findings: the first says our data disagrees with the world, and a rising
    // count there is the signal that something upstream is writing bad
    // postal codes or bad country text.
    const rejected = result.results.filter(r => r.status.startsWith('rejected_')).length

    return jsonResponse({
      success: true,
      mode,
      processed: result.results.length,
      matched,
      geocoded,
      skipped,
      rejected,
      errors,
      remaining: result.remaining,
      results: result.results,
    }, 200, req)
  } catch (error) {
    console.error('Backfill error:', error)
    return errorResponse((error as Error).message, 500, req)
  } finally {
    await flushPhotonMetrics()
  }
})
