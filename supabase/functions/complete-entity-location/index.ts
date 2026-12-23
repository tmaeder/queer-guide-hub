import tzlookup from 'npm:tz-lookup@6.1.25'
import { getServiceClient, requireAdmin, corsResponse, jsonResponse, errorResponse } from '../_shared/supabase-client.ts'
import { hasValidWebhookSecret } from '../_shared/webhook-auth.ts'
import { canQueryNamedPlace, eventVenuePoint, selectFeature, type Feature } from './evidence.ts'
import { flushPhotonMetrics, photonBatchPaused, photonReverse, photonSearch, photonThrottleMs, type PhotonUpstream } from '../_shared/photon-client.ts'

const CALLER = 'complete-entity-location'
const delay = (upstream: PhotonUpstream) => new Promise(r => setTimeout(r, photonThrottleMs(upstream)))
const must = (result: { error: { message: string } | null }) => { if (result.error) throw new Error(result.error.message) }

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const db = getServiceClient()
  // requireAdmin returns a Response on failure, and a Response is truthy, so its
  // result must be checked with instanceof, never read as a boolean.
  if (!hasValidWebhookSecret(req, 'WEBHOOK_SECRET')) {
    const auth = await requireAdmin(req, db)
    if (auth instanceof Response) return auth
  }
  if (photonBatchPaused()) {
    // Hold the worker lease while paused. kick_due_entity_location_worker() and
    // the wake triggers only enqueue while the lease is free, so without this
    // they saw ~10k due rows and woke a paused worker every 30 s (2,300 idle
    // runs a day while PHOTON_MODE=retired). One paused run per 6 h remains.
    const pausedUntil = new Date(Date.now() + 6 * 3600_000).toISOString()
    const hold = await db.from('entity_location_worker_lease').update({ until_at: pausedUntil }).eq('id', true)
    if (hold.error) console.warn(JSON.stringify({ event: 'entity_location_pause_hold_failed', error: hold.error.message }))
    console.info(JSON.stringify({ event: 'entity_location_batch_paused', reason: 'batch_provider_unavailable' }))
    return jsonResponse({ success: true, paused: true, reason: 'batch_provider_unavailable' }, 200, req)
  }
  const request = await req.json().catch(() => ({}))
  const bulk = request.bulk === true
  const budgetMs = bulk ? 100000 : 40000
  const started = Date.now()
  const counts = { processed: 0, filled: 0, no_match: 0, failed: 0, stale: 0, blocked: 0 }
  // 21 keeps the bulk lease at three minutes while fitting the 100-second budget.
  const claim = await db.rpc('claim_entity_location_jobs', { p_limit: bulk ? 21 : 20 })
  if (claim.error) {
    // PostgREST can briefly lose its schema cache during maintenance. Cron will
    // retry next minute; a 500 here makes the automation circuit breaker
    // unschedule the only durable backfill runner.
    if (/could not query the database for the schema cache/i.test(claim.error.message)) {
      return jsonResponse({ success: true, retryable: true, reason: 'temporary_database_unavailable', ...counts }, 200, req)
    }
    return errorResponse(claim.error.message, 500, req)
  }
  const jobs = claim.data || []
  let providerBlocked = false
  for (const job of jobs) {
    if (providerBlocked || Date.now() - started > budgetMs) {
      const patch = providerBlocked
        ? { status: 'pending', next_attempt_at: new Date(Date.now() + 30 * 60_000).toISOString() }
        : { status: 'pending' }
      must(await db.from('entity_location_jobs').update(patch).eq('entity_table', job.entity_table).eq('entity_id', job.entity_id).eq('fingerprint', job.fingerprint).eq('status', 'running'))
      continue
    }
    counts.processed++
    const finish = async (patch: Record<string, unknown>) => {
      must(await db.from('entity_location_jobs').update({ ...patch, updated_at: new Date().toISOString() })
        .eq('entity_table', job.entity_table).eq('entity_id', job.entity_id).eq('fingerprint', job.fingerprint))
    }
    try {
      const loaded = await db.from(job.entity_table).select('*').eq('id', job.entity_id).maybeSingle()
      must(loaded)
      const row = loaded.data
      if (!row || row.duplicate_of_id) { await finish({ status: 'done' }); continue }
      if (row.safety_gated === true) {
        await finish({ status: 'no_match', last_error: 'blocked_by_existing_location_policy' })
        counts.no_match++
        continue
      }
      for (const key of ['address','postal_code','timezone','website','city','country']) {
        if (typeof row[key] === 'string' && !row[key].trim()) row[key] = null
      }
      const patch: Record<string, unknown> = {}
      const isEvent = job.entity_table === 'events'
      let venueSource: string | null = null
      let cityName = row.city || null
      let code: string | null = null
      if (row.city_id) {
        const city = await db.from('cities').select('name, country_id, timezone, latitude, longitude').eq('id', row.city_id).maybeSingle()
        must(city)
        cityName ||= city.data?.name
        if (!row.country_id && city.data?.country_id) patch.country_id = city.data.country_id
        if (!row.timezone && city.data?.timezone) patch.timezone = city.data.timezone
        if (!row.timezone && !patch.timezone && city.data?.latitude != null && city.data?.longitude != null
          && !(Number(city.data.latitude) === 0 && Number(city.data.longitude) === 0)) {
          patch.timezone = tzlookup(Number(city.data.latitude), Number(city.data.longitude))
        }
      }
      if (!row.country_id && !patch.country_id && row.country) {
        const resolved = await db.rpc('resolve_country_from_text', { p_country: row.country, p_city: cityName })
        must(resolved); if (resolved.data) patch.country_id = resolved.data
      }
      const countryId = row.country_id || patch.country_id
      if (countryId) {
        const co = await db.from('countries').select('code').eq('id', countryId).maybeSingle()
        must(co); code = co.data?.code || null
      }
      let latitude = row.latitude == null ? null : Number(row.latitude)
      let longitude = row.longitude == null ? null : Number(row.longitude)
      if (isEvent && row.venue_id && (latitude == null || longitude == null)) {
        const venue = await db.from('venues').select('name,address,latitude,longitude,city_id,country_id,review_status,safety_gated')
          .eq('id', row.venue_id).is('duplicate_of_id', null).maybeSingle()
        must(venue)
        if (venue.data && venue.data.review_status !== 'archived' && venue.data.safety_gated !== true) {
          const point = eventVenuePoint({ ...row, latitude, longitude }, {
            ...venue.data,
            latitude: venue.data.latitude == null ? null : Number(venue.data.latitude),
            longitude: venue.data.longitude == null ? null : Number(venue.data.longitude),
          })
          if (point) {
            patch.latitude = point.latitude
            patch.longitude = point.longitude
            latitude ??= point.latitude
            longitude ??= point.longitude
            venueSource = `linked-venue:${row.venue_id}`
          }
        }
      }
      const coords = latitude != null && longitude != null
      if (coords && !row.timezone) patch.timezone = tzlookup(latitude!, longitude!)
      const input = { ...row, latitude, longitude, city: cityName }
      let matched = false
      if (!venueSource && (!isEvent || row.is_public === true) && (!row.city_id || !row.country_id || !row.postal_code || !coords)) {
        const query = [input.address, input.postal_code, cityName].filter(Boolean).join(', ')
        if (coords || canQueryNamedPlace(input, code)
          || (input.address && /\d/.test(input.address) && (cityName || input.postal_code || input.address.includes(',')))) {
          const res = coords
            ? await photonReverse(latitude!, longitude!, { caller: CALLER, lang: 'en', limit: 5 })
            : await photonSearch(query, { caller: CALLER, lang: 'en', limit: 5, countryCode: code || undefined })
          if (res.status === 403 || res.status === 429) {
            providerBlocked = true
            counts.blocked++
            await finish({ status: 'error', attempts: 4, last_error: `provider_blocked_${res.status}` })
            continue
          }
          if (!res.ok) throw new Error(`photon_${res.status}`)
          const body = res.data as { features?: Feature[] }
          const hit = selectFeature(input, code, body.features || [], coords)
          if (hit) {
            matched = true
            const p = hit.properties!
            const [lon, lat] = hit.geometry!.coordinates!
            if (!coords) { patch.latitude = lat; patch.longitude = lon; patch.timezone ||= tzlookup(lat, lon) }
            if (!row.postal_code && p.postcode) patch.postal_code = p.postcode
            if (!row.state && p.state) patch.state = p.state
            if (!row.country_id) {
              const co = await db.from('countries').select('id').eq('code', p.countrycode.toUpperCase()).is('duplicate_of_id', null).maybeSingle()
              must(co); if (co.data) patch.country_id = co.data.id
            }
            if (!row.city_id && p.city) {
              const city = await db.rpc('city_resolve_or_create', { p_name: p.city, p_country_code: p.countrycode.toUpperCase(),
                p_lat: coords ? latitude : lat, p_lng: coords ? longitude : lon,
                p_source_slug: 'photon-location', p_actor: 'entity-location-completion' })
              must(city)
              const result = Array.isArray(city.data) ? city.data[0] : city.data
              if (result?.city_id && result.action !== 'refused') patch.city_id = result.city_id
            }
          }
          await delay(res.upstream)
        }
      }
      const applied = await db.rpc('apply_entity_location', { p_table: job.entity_table, p_id: job.entity_id,
        p_fingerprint: job.fingerprint, p_patch: patch,
        p_source: venueSource ?? (matched ? 'photon-openstreetmap' : 'city/timezone-boundaries') })
      must(applied)
      if (applied.data?.stale) {
        counts.stale++
        const refreshed = await db.rpc('refresh_stale_entity_location_job', {
          p_table: job.entity_table, p_id: job.entity_id, p_fingerprint: job.fingerprint,
        })
        must(refreshed)
        continue
      }
      counts.filled += applied.data?.filled || 0
      const completed = applied.data?.row || row
      const state = completed.city_id && completed.country_id && completed.postal_code?.trim()
        && completed.latitude != null && completed.longitude != null && completed.timezone?.trim() ? 'done' : 'no_match'
      if (state === 'no_match') counts.no_match++
      // Applying the patch fires the enqueue trigger with a new fingerprint. Complete that new job only
      // when its row equals the original snapshot plus our patch; concurrent edits remain pending.
      must(await db.from('entity_location_jobs').update({ status: state, last_error: state === 'no_match'
        ? applied.data?.blocked ? 'blocked_by_existing_location_policy' : 'insufficient_or_unmatched_address_evidence'
        : null, updated_at: new Date().toISOString() })
        .eq('entity_table', job.entity_table).eq('entity_id', job.entity_id).in('fingerprint', [job.fingerprint, applied.data?.fingerprint || job.fingerprint]))
    } catch (e) {
      counts.failed++
      const message = e instanceof Error ? e.message : ''
      const reason = /^photon_[0-9]{1,3}$/.test(message) ? message : 'location_processing_error'
      await finish({ status: 'error', attempts: job.attempts + 1, last_error: reason,
        next_attempt_at: new Date(Date.now() + 60000 * 2 ** job.attempts).toISOString() })
    }
  }
  if (jobs.length) {
    const released = await db.rpc('release_entity_location_lease', { p_claimed_at: jobs[0].updated_at })
    if (released.error) {
      if (/could not query the database for the schema cache/i.test(released.error.message)) {
        return jsonResponse({ success: true, retryable: true, reason: 'temporary_database_unavailable', ...counts }, 200, req)
      }
      return errorResponse(released.error.message, 500, req)
    }
  }
  await flushPhotonMetrics()
  console.info(JSON.stringify({ event: 'entity_location_batch', ...counts,
    error_rate: counts.processed ? (counts.failed + counts.blocked) / counts.processed : 0,
    finished_at: new Date().toISOString() }))
  return jsonResponse({ success: true, ...counts }, 200, req)
})
