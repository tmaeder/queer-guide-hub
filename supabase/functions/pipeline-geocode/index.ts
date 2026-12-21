import { photonBatchPaused } from '../_shared/photon-client.ts'
import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import { logPipelineError } from '../_shared/pipeline-error-log.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import { photonForward, photonPause, photonReverse, type PhotonPlace } from '../_shared/photon.ts'
import { flushPhotonMetrics } from '../_shared/photon-client.ts'
import { postalContradicts, countryContradicts } from '../backfill-venue-cities/geocode-guard.ts'
import { str, num, cityCorroborates, fillableGaps, applyPlace, mayForwardGeocode, type Loc } from '../_shared/staging-geo-fill.ts'

// ============================================================
// Pipeline Geocode
//
// Fills the geographic fields of a STAGING row from the signals already on it,
// before pipeline-validate counts warnings. Runs after pipeline-normalize and
// before pipeline-deduplicate so dedup can use coordinates. Idempotent and
// self-healing: re-processes any row that still has a fillable gap.
//
// WHY THIS MATTERS AND WHAT IT FIXES (measured 2026-10-04). The governance
// review queue held 66 open items — the entire inbox — and 65 of them were
// venues and events whose geographic fields were empty while the inputs to
// derive them sat on the same row. `pipeline-validate` routes a row to a human
// at three warnings of ANY kind (warnReview = 3) and counts them unweighted, so
// `W_NO_COUNTRY` on a row carrying coordinates cost exactly as much as a real
// gap and pushed 40 gaybasel venues into `pending_review`. The 18 Amsterdam
// events carried city + country + timezone + a full street address and were
// flagged `W_NO_GEO`.
//
// THREE THINGS WERE WRONG AND ALL THREE ARE HERE:
//   1. This function was wired to NO cron. It existed, selected
//      `disposition='pending'` (which all 66 rows were), was idempotent, and
//      had never been invoked by the recurring engine — it appeared only as a
//      node in the manual `events-ingestion-bulletproof` Builder DAG, and
//      `venue-ingestion-unified` had no geocode node at all.
//   2. It wrote ONLY lat/lng, discarding Photon's `properties` — which carry
//      `countrycode`, `postcode` and `state` in the SAME response. A row
//      geocoded for `W_NO_COORDS` paid for the network call and kept three of
//      its four gaps.
//   3. It had no reverse arm, so a row that already had coordinates and was
//      missing only the country could not be helped at all. That was 14 of the
//      27 pending `W_NO_COUNTRY` venue rows.
//
// NOT FIXED HERE, DELIBERATELY: `pipeline-normalize` has the full alias set and
// its own geocoder but selects `normalized_data IS NULL`, while
// `writeToStaging` fills that column at insert — so all ~38 adapter paths skip
// it. Widening that selector was considered and REFUSED: normalize overwrites
// `normalized_data` wholesale from `raw_data` alone, so re-running it over
// adapter rows would discard every adapter-specific field (`venue_name`,
// `accessibility_attributes`, `metadata.source_contract`, gaybasel's resolved
// country). This function mutates the location block ADDITIVELY, which is the
// only safe shape. Do not do both.
//
// WRITES ARE FILL-ONLY. A source value outranks the geocoder, the rule
// `pipeline-normalize:81-84` already applies. The geocoder is a fallback for
// absence, never a correction — correcting a stored value is
// `backfill-venue-cities`' forward_repair job, which has its own audit trail.
// ============================================================

// Pacing follows whichever upstream answered last (photon-client.ts): komoot
// asks for ~1 request/second, the self-hosted instance does not. Without it a
// 50-row batch against komoot is 50 rapid requests and the service answers 429,
// which — since photonForward throws rather than returning null — abandons rows
// instead of silently mislabelling them.
const CALLER = 'pipeline-geocode'
const GEOCODED_TYPES = ['venue', 'event', 'stay']

type Refusal =
  | 'no_query'
  | 'no_locality_context'
  | 'no_hit'
  | 'city_not_corroborated'
  | 'country_contradicts'
  | 'postal_contradicts'
  | 'coords_contradict_city'

interface RowOutcome {
  id: string
  entity_type: string
  arm: 'forward' | 'reverse' | 'skip'
  filled: string[]
  refused?: Refusal
  /** True when this row's `ai_validation_status` was reset so validate re-runs. */
  revalidate?: boolean
  /** Present only on a refusal or a fill, for the dry-run reader. */
  detail?: string
}

Deno.serve(withErrorReporting('pipeline-geocode', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const _auth = await requireInternalOrAdmin(req, getServiceClient()); if (_auth instanceof Response) return _auth
  const supabase = getServiceClient()

  try {
    if (photonBatchPaused()) {
      return jsonResponse({ success: true, paused: true, reason: 'batch_provider_unavailable' }, 200, req)
    }
    const body = await req.json().catch(() => ({}))
    const pipelineRunId = body.pipeline_run_id as string | undefined
    const entityType = body.entityType as string | undefined
    const batchSize = (body.batch_size as number | undefined) ?? 50
    const dryRun = body.dry_run === true
    const stagingIds = Array.isArray(body.staging_ids) ? body.staging_ids as string[] : undefined

    let q = supabase
      .from('ingestion_staging')
      .select('id, normalized_data, entity_type, target_table, ai_validation_status, reviewed_by')
      .not('normalized_data', 'is', null)
      .in('disposition', ['pending'])
      .order('created_at', { ascending: true })
      .limit(batchSize)

    if (pipelineRunId) q = q.eq('pipeline_run_id', pipelineRunId)
    // Only these types are ever geocoded below. Without the filter the oldest
    // 25 pending rows were ~29k marketplace rows, so every batch skipped all
    // of them, and the unindexed scan ran 11.3s into the 8s timeout (HTTP 500,
    // staging_geocode auto-paused 2026-12-06). Index: 99991797176366.
    q = entityType ? q.eq('entity_type', entityType) : q.in('entity_type', GEOCODED_TYPES)
    // Explicit id list for the one-shot drain of an existing backlog, so it does
    // not have to race the created_at cursor.
    if (stagingIds?.length) q = q.in('id', stagingIds)

    const { data: items, error } = await q
    if (error) return errorResponse(`load: ${error.message}`, 500, req)
    if (!items || items.length === 0) {
      return jsonResponse({ success: true, items: 0, message: 'nothing to geocode' }, 200, req)
    }

    // Keyed by the forward query, so the same city scraped 500 times costs one
    // network call. Cold on every cold start, which is fine — repeat queries
    // within one batch are the win.
    const cache = new Map<string, PhotonPlace & { lat: number; lng: number } | null>()

    const results: RowOutcome[] = []
    let forwardCalls = 0, reverseCalls = 0, written = 0, transportFailures = 0
    const refusals: Record<string, number> = {}
    const refuse = (o: RowOutcome, r: Refusal, detail?: string) => {
      o.refused = r
      if (detail) o.detail = detail
      refusals[r] = (refusals[r] ?? 0) + 1
    }

    for (const item of items) {
      const n = (item.normalized_data ?? {}) as Record<string, unknown>
      const type = item.entity_type ?? entityType ?? ''
      const loc = (n.location as Loc) ?? {}
      const outcome: RowOutcome = { id: item.id, entity_type: String(type), arm: 'skip', filled: [] }

      // Only venue/event/stay. Places usually come from Wikipedia with geo, and
      // marketplace/news/personality have no geography to fill.
      if (!GEOCODED_TYPES.includes(String(type))) { results.push(outcome); continue }

      const gaps = fillableGaps(loc)
      if (gaps.length === 0) { results.push(outcome); continue }

      const rowCity = str(loc.city)
      const rowCountry = str(loc.country) ?? str(loc.country_code)
      const lat = num(loc.lat), lng = num(loc.lng)

      let place: PhotonPlace | null = null
      let coords: { lat: number; lng: number } | undefined

      if (lat !== null && lng !== null) {
        // REVERSE. This arm exists for the row that already has coordinates and
        // is missing only the country — 14 of the 27 pending `W_NO_COUNTRY`
        // venue rows.
        outcome.arm = 'reverse'
        try {
          if (reverseCalls > 0 || forwardCalls > 0) await photonPause()
          place = await photonReverse(lat, lng, CALLER)
          reverseCalls++
        } catch (e) {
          // A 429 or a 5xx is "ask again later", never "this point has no
          // country". Counted apart from the refusals for exactly that reason:
          // a refusal is a decision ABOUT THE ROW, and this is not one.
          transportFailures++
          outcome.detail = `photon_unavailable: ${(e as Error).message}`
          results.push(outcome); continue
        }
        if (!place) { refuse(outcome, 'no_hit'); results.push(outcome); continue }

        // THE POINT IS AUTHORITATIVE ABOUT ITSELF, NOT ABOUT THIS ROW, so the
        // row's own city text still has to corroborate it. A first version
        // skipped this on the reasoning that a reverse lookup has no query to
        // get wrong — true, and not the risk. The risk is a coordinate that was
        // already wrong before this function ran: measured, one row claims
        // `Basel`/CH and carries 46.362/9.036, which is in TICINO 180 km away,
        // and an uncorroborated reverse arm stamps `state=Ticino` and a Ticino
        // postcode onto a Basel venue — deriving new wrong fields from an
        // existing wrong one. The country matches, so `countryContradicts`
        // cannot see it.
        //
        // Measured against the six legitimate reverse rows, all six corroborate
        // (`Rodersdorf`→Rodersdorf, `Basel-Stadt`→Basel, `Klybeck-Areal`→
        // district Klybeck, `Aarburg`, `Frick`, `Allschwil`) and only the
        // Ticino row refuses. Same rule as tg_event_venue_geography: when the
        // geography disagrees with the row, skip the WHOLE derived block rather
        // than the field that happens to disagree.
        //
        // Fails open when the row has no city at all — absence is not
        // disagreement, and such a row has nothing better to offer.
        if (rowCity && !cityCorroborates(rowCity, place)) {
          refuse(outcome, 'coords_contradict_city',
            `${rowCity} vs name=${place.name ?? '(none)'} city=${place.city ?? '(none)'} district=${place.district ?? '(none)'}`)
          results.push(outcome); continue
        }
      } else {
        // FORWARD.
        outcome.arm = 'forward'
        // A bare city with no address and no country is the namesake trap:
        // `limit=1` answers with the most prominent Portland and the name
        // corroborates, because the name genuinely matches.
        if (!mayForwardGeocode(loc)) {
          refuse(outcome, 'no_locality_context', `city=${rowCity ?? '(none)'} address=(none) country=(none)`)
          results.push(outcome); continue
        }
        const query = [str(loc.address), rowCity, rowCountry].filter(Boolean).join(', ')
        if (query.length < 4) { refuse(outcome, 'no_query', query); results.push(outcome); continue }

        const key = query.toLowerCase()
        if (cache.has(key)) {
          place = cache.get(key) ?? null
        } else {
          let hit: (PhotonPlace & { lat: number; lng: number }) | null
          try {
            if (forwardCalls > 0) await photonPause()
            hit = await photonForward(query, CALLER)
          } catch (e) {
            // Transport failure or rate limit. NOT cached and NOT counted as a
            // refusal about this row — the next pass retries it.
            transportFailures++
            outcome.detail = `photon_unavailable: ${(e as Error).message}`
            results.push(outcome); continue
          }
          forwardCalls++
          cache.set(key, hit)
          place = hit
        }
        if (!place) { refuse(outcome, 'no_hit', query); results.push(outcome); continue }

        const hit = place as PhotonPlace & { lat: number; lng: number }
        if (!cityCorroborates(rowCity, hit)) {
          refuse(outcome, 'city_not_corroborated', `${rowCity ?? '(none)'} vs name=${hit.name ?? '(none)'} city=${hit.city ?? '(none)'} district=${hit.district ?? '(none)'}`)
          results.push(outcome); continue
        }
        coords = { lat: hit.lat, lng: hit.lng }
      }

      // A contradicting answer discards the WHOLE hit, not just the field that
      // disagrees. If Photon places the point in a different country from the
      // one the row claims, its postcode and state are equally suspect — the
      // same rule tg_event_venue_geography applies when a venue is too far from
      // its event.
      if (countryContradicts(rowCountry, place.countrycode)) {
        refuse(outcome, 'country_contradicts', `${rowCountry} vs ${place.countrycode}`)
        results.push(outcome); continue
      }
      if (postalContradicts(str(loc.postal_code), place.postcode)) {
        refuse(outcome, 'postal_contradicts', `${str(loc.postal_code)} vs ${place.postcode}`)
        results.push(outcome); continue
      }

      const { next, filled } = applyPlace(loc, place, coords)
      outcome.filled = filled
      if (filled.length === 0) { results.push(outcome); continue }

      // RE-OPEN FOR VALIDATION, because filling the gap is only half the fix.
      //
      // `pipeline-validate` selects `.eq('ai_validation_status','pending')`, so a
      // row it has already judged is never looked at again. Without this, a row
      // that arrives between the geocode tick and the validate tick is validated
      // un-geocoded, filled an hour later, and then keeps the warnings it no
      // longer deserves forever — which is the stuck state this whole change
      // exists to clear, reintroduced one hour wide.
      //
      // ONLY WHERE NO HUMAN HAS DECIDED. `reviewed_by IS NULL` is the guard:
      // re-validating a row a person has already approved or rejected would
      // discard that decision, which is the 40-day `ai_validation_status`
      // incident (20260916120000) in reverse. `trg_staging_human_approval_clears_
      // validation` owns the human path and is deliberately left alone.
      const alreadyJudged = item.ai_validation_status != null && item.ai_validation_status !== 'pending'
      const humanDecided = item.reviewed_by != null
      const reopen = alreadyJudged && !humanDecided
      if (reopen) outcome.revalidate = true

      if (!dryRun) {
        const updated = { ...n, location: next, geocoded_by: 'photon', geocoded_at: new Date().toISOString() }
        const patch: Record<string, unknown> = {
          normalized_data: updated,
          updated_at: new Date().toISOString(),
        }
        if (reopen) patch.ai_validation_status = 'pending'
        // The geo fill itself is applied unconditionally — a human-approved row
        // is about to commit and benefits from complete geography, and writing
        // `location` does not touch their decision. Only the RE-OPEN carries the
        // `reviewed_by IS NULL` predicate, as a guard against a human deciding
        // between the SELECT above and this UPDATE. Applying that predicate to
        // the whole statement would silently drop the fill on exactly the rows
        // that are closest to committing.
        let upd = supabase.from('ingestion_staging').update(patch).eq('id', item.id)
        if (reopen) upd = upd.is('reviewed_by', null)
        const { error: upErr } = await upd
        if (upErr) {
          console.error(`geocode update ${item.id}:`, upErr.message)
          outcome.detail = `update_failed: ${upErr.message}`
          results.push(outcome); continue
        }
      }
      written++
      results.push(outcome)
    }

    await flushPhotonMetrics()
    return jsonResponse({
      success: true,
      items: items.length,
      written,
      forward_calls: forwardCalls,
      reverse_calls: reverseCalls,
      // Separate from `refusals`: an unreachable geocoder is not a decision
      // about any row, and folding the two together is how a dead upstream
      // reads as a clean corpus.
      transport_failures: transportFailures,
      revalidated: results.filter((r) => r.revalidate).length,
      // Named per reason rather than a single `skipped` total: a refusal and a
      // FALSE refusal are indistinguishable in an aggregate counter, so a
      // vocabulary gap has to show up as a rising count against a named reason.
      refusals,
      dry_run: dryRun,
      // Per-row, always. The tallies above cannot tell a correct refusal from a
      // wrong one; the caller is expected to read these.
      results,
    }, 200, req)
  } catch (e) {
    console.error('pipeline-geocode:', e)
    await logPipelineError(supabase, 'pipeline-geocode', e, { severity: 'fatal' })
    return errorResponse((e as Error).message, 500, req)
  }
}))
