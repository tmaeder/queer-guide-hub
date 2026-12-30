import { parseIngestionCohort } from '../_shared/ingestion-cohort.ts'
import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import {
  normalizePhone, normalizeEmail, extractDomain, normalizeName, sha256Hex, normalizeCoordinate,
} from '../_shared/venue-pipeline-utils.ts'
import {
  inferAccommodationType, normalizeAmenities, normalizeStarRating,
  normalizePlatformIds, detectLgbtqMarkers,
} from '../_shared/hotel-pipeline-utils.ts'
import { computeIdempotencyKey } from '../_shared/idempotency.ts'
import { logPipelineError } from '../_shared/pipeline-error-log.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import { flushPhotonMetrics, photonSearch } from '../_shared/photon-client.ts'
import { coerceLgbtiConnection } from '../_shared/lgbti-connection.ts'
import { resolveContentType } from '../_shared/content-registry.ts'
import { extractSocialUrlsFromText, normalizeSocialLinks, detectPlatform, canonicalizeUrl } from '../_shared/social.ts'
import { normalizeVenueCategory } from '../_shared/venue-category.ts'
import { isValidTimeZone } from '../_shared/submission-event-time.ts'
import {
  isKnownPlaceholderPersonalityImage,
  normalizeLegacyPersonalityFields,
  normalizeWikidata,
} from '../_shared/personality-contract.ts'

// ============================================================
// Pipeline Normalize
// Reads raw_data → writes normalized_data + idempotency keys.
// Venue-aware: populates phone_e164 / website_domain / email_lower / name_normalized
// into normalized_data for downstream dedup & commit.
// ============================================================

Deno.serve(withErrorReporting('pipeline-normalize', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const _auth = await requireInternalOrAdmin(req, getServiceClient()); if (_auth instanceof Response) return _auth
  const supabase = getServiceClient()

  try {
    const body = await req.json().catch(() => ({}))
    let cohort: ReturnType<typeof parseIngestionCohort>
    try { cohort = parseIngestionCohort(body) } catch { return errorResponse('invalid_ingestion_cohort', 400, req) }
    const pipelineRunId = body.pipeline_run_id as string | undefined
    const entityType    = body.entityType as string
    const targetTable   = body.targetTable as string | undefined
    const batchSize     = body.batch_size || 50
    const dryRun        = body.dry_run || false

    let query = supabase
      .from('ingestion_staging')
      .select('id, raw_data, source_type, source_name, entity_type, target_table, source_entity_id, payload_hash')
      .is('normalized_data', null)
      .order('created_at', { ascending: true })
      .limit(batchSize)

    // Scope to current pipeline run when provided so executor invocations
    // don't get starved behind legacy backlog.
    if (pipelineRunId) query = query.eq('pipeline_run_id', pipelineRunId)
    if (entityType)    query = query.eq('entity_type', entityType)

    if (targetTable) query = query.eq('target_table', targetTable).in('disposition', ['pending', 'approved'])
    if (cohort) query = query.in('id', cohort.ids).eq('target_table', cohort.targetTable).in('disposition', ['pending', 'approved'])

    const { data: items, error } = await query
    if (error) return errorResponse(`load staging: ${error.message}`, 500, req)
    if (!items || items.length === 0) {
      return jsonResponse({ success: true, items: 0, message: 'nothing to normalize' }, 200, req)
    }

    let ok = 0, failed = 0, duplicates = 0

    for (const item of items) {
      try {
        const raw  = (item.raw_data ?? {}) as Record<string, unknown>
        const type = item.entity_type || entityType || guessEntityType(item.target_table)
        const normalized = normalizeItem(raw, type)

        // Geocode enrichment: events + venues without coords but with address/city
        if ((type === 'event' || type === 'venue') && !dryRun) {
          const loc = (normalized.location as Record<string, unknown>) ?? {}
          const hasGeo = Number.isFinite(loc.lat as number) && Number.isFinite(loc.lng as number)
          const addrParts = [loc.address, loc.city, loc.country].filter(Boolean).map(String).join(', ')
          if (!hasGeo && addrParts.length > 3) {
            try {
              const geo = await geocodeAddress(addrParts)
              if (geo) {
                const target = normalized.location as Record<string, unknown>
                target.lat = geo.lat
                target.lng = geo.lng
                // Fill only what is still empty — a source-provided value always
                // outranks the geocoder's guess.
                if (!target.state && geo.state) target.state = geo.state
                if (!target.postal_code && geo.postcode) target.postal_code = geo.postcode
                if (!target.country_code && geo.countrycode) target.country_code = geo.countrycode
                if (!target.country && geo.countrycode) target.country = geo.countrycode
                normalized.geocoded_by = 'photon'
                normalized.geocoded_at = new Date().toISOString()
              }
            } catch (e) {
              console.warn(`geocode ${item.id} skipped:`, (e as Error).message)
            }
          }
        }

        // Idempotency: compute source_entity_id + payload_hash
        const sourceEntityId = item.source_entity_id
          ?? (String(raw.id ?? raw.external_id ?? raw.source_id ?? raw.fsq_id ?? raw.place_id
                ?? raw.awin_id ?? raw.product_id ?? raw.listing_id ?? raw.event_id ?? raw.url ?? '')
                .trim() || null)

        const payloadHash = item.payload_hash
          ?? await sha256Hex(JSON.stringify(raw))

        // Deterministic idempotency_key shared with SQL trigger
        // (compute_staging_idempotency_key) — required to participate in the
        // ux_ingestion_staging_source_idem unique index.
        const idempotencyKey = await computeIdempotencyKey(
          item.source_name,
          sourceEntityId,
          payloadHash,
          item.id,
        )

        if (!dryRun) {
          const { error: upErr } = await supabase.from('ingestion_staging').update({
            normalized_data:   normalized,
            entity_type:       type,
            source_entity_id:  sourceEntityId,
            payload_hash:      payloadHash,
            idempotency_key:   idempotencyKey,
            updated_at:        new Date().toISOString(),
          }).eq('id', item.id)

          if (upErr) throw new Error(upErr.message)

          await supabase.from('ingestion_events').insert({
            staging_id: item.id,
            stage:      'normalize',
            new_status: 'normalized',
            actor:      'pipeline-normalize',
            payload:    { entity_type: type, source_entity_id: sourceEntityId },
          })
        }
        ok++
      } catch (e) {
        console.error(`normalize ${item.id}:`, (e as Error).message)
        // A row staged without a payload hash gets one here; when another row
        // already holds the same source, entity and hash, this one is a second
        // copy of the same payload, not a failure. Counting it as one paused
        // city_ingestion_pilot (20/20 "failed" on 2026-12-07), and leaving
        // normalized_data empty made the uncohorted run retry it every hour.
        const duplicate = isDuplicatePayload((e as Error).message)
        if (!dryRun) {
          await supabase.from('ingestion_staging').update({
            error_message: duplicate ? 'normalize: duplicate of an already staged payload' : `normalize: ${(e as Error).message}`,
            disposition:   'rejected',
            ...(duplicate ? { normalized_data: { duplicate_payload: true } } : {}),
            updated_at:    new Date().toISOString(),
          }).eq('id', item.id)
          await supabase.from('ingestion_events').insert({
            staging_id: item.id, stage: 'normalize', new_status: 'rejected',
            actor: 'pipeline-normalize', payload: { error: (e as Error).message },
          })
        }
        if (duplicate) duplicates++
        else failed++
      }
    }

    await flushPhotonMetrics()
    return jsonResponse({
      success: true,
      items: ok,
      items_total: items.length,
      items_processed: ok + failed + duplicates,
      items_succeeded: ok,
      items_failed: failed,
      duplicates,
      dry_run: dryRun,
    }, 200, req)
  } catch (error) {
    console.error('pipeline-normalize:', error)
    await logPipelineError(supabase, 'pipeline-normalize', error, { severity: 'fatal' })
    return errorResponse((error as Error).message, 500, req)
  }
}))

export function isDuplicatePayload(message: string): boolean {
  return message.includes('uk_ingestion_staging_source_payload_idem')
}

function guessEntityType(t: string | null): string {
  if (!t) return 'unknown'
  // Known tables resolve through the content registry (same canonical
  // entity_type spellings the old inline map emitted); anything the registry
  // doesn't know keeps the naive-singularize fallback.
  return resolveContentType(t)?.entityType ?? t.replace(/s$/, '')
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function normalizeItem(raw: Record<string, unknown>, entityType: string): Record<string, unknown> {
  const n: Record<string, unknown> = {
    entity_type: entityType,
    source_id: raw.id ?? raw.source_id ?? raw.external_id ?? null,
  }

  // Social ingestion rows come from community_submissions and surface their
  // signals as `_*` keys on raw_data (set by source-community-submissions).
  // Hydrate them into the standard slots before the normal field mapping
  // runs, so vision_summary / ocr_text / raw_text actually flow through.
  if (typeof raw._platform === 'string') {
    hydrateSocialSignalsIntoRaw(raw)
  }

  n.name        = cleanText(raw.name || raw.title || raw.display_name || '')
  n.description = cleanText(raw.description || raw.body || raw.content || raw.summary || '')

  // Location — also check raw.geo.lat/lng (outsavvy, gaycities scraper format)
  const loc = (raw.location ?? {}) as Record<string, unknown>
  const geo = (raw.geo ?? {}) as Record<string, unknown>
  const lat = normalizeCoordinate(raw.lat ?? raw.latitude ?? loc.lat ?? geo.lat)
  const lng = normalizeCoordinate(raw.lng ?? raw.longitude ?? loc.lng ?? raw.lon ?? geo.lng)
  if (lat !== null || lng !== null || raw.address || raw.city || raw.country) {
    const country = cleanText(raw.country || loc.country || '')
    // state/postal_code accept every alias the sources actually emit — notably
    // `postcode`, which source-osm-venue has always sent and which was silently
    // dropped here, so it never reached venues.postal_code.
    // Canonical output keys are `state` and `postal_code`.
    n.location = {
      lat,
      lng,
      address: cleanText(raw.address || loc.address || ''),
      city:    cleanText(raw.city || loc.city || ''),
      country: country || null,
      country_code: String(raw.country_code || raw.countryCode || loc.country_code || '').toUpperCase().slice(0, 2) || null,
      state: cleanText(
        raw.state || raw.region || raw.province || raw.administrative_area
        || loc.state || loc.region || loc.province || '',
      ) || null,
      postal_code: cleanText(
        raw.postal_code || raw.postcode || raw.zip || raw.zip_code || raw.postalCode
        || loc.postal_code || loc.postcode || loc.zip || '',
      ) || null,
      // Structured street parts (NormalizedItem.location.street / house_number /
      // address_extra). Read from the location block ONLY: a top-level
      // `raw.street` is a full street line in some sources (refuge-restrooms),
      // and reading it here would store "123 Main St" as a street name.
      street: cleanText(loc.street || '') || null,
      house_number: cleanText(loc.street ? loc.house_number || '' : '') || null,
      address_extra: cleanText(loc.street ? loc.address_extra || '' : '') || null,
    }
  }

  // Dates (events) — also check start_datetime/end_datetime (outsavvy format)
  const startDate = raw.start_date || raw.start_datetime || raw.date || raw.created_at || raw.published_at
  const endDate = raw.end_date || raw.end_datetime
  if (startDate) {
    n.dates = {
      start: normalizeDate(startDate),
      end:   normalizeDate(endDate),
    }
  }

  // Tags
  if (raw.tags || raw.categories || raw.keywords) {
    const tags = raw.tags || raw.categories || raw.keywords
    n.tags = Array.isArray(tags)
      ? tags.map(String)
      : String(tags).split(',').map((t) => t.trim()).filter(Boolean)
  }

  // URLs
  const urls: string[] = []
  if (raw.url)     urls.push(String(raw.url))
  if (raw.website) urls.push(String(raw.website))
  if (raw.link)    urls.push(String(raw.link))
  if (urls.length) n.urls = urls

  // Images
  const images: string[] = []
  if (raw.image)     images.push(String(raw.image))
  if (raw.image_url) images.push(String(raw.image_url))
  if (raw.photo)     images.push(String(raw.photo))
  if (Array.isArray(raw.images)) images.push(...raw.images.map(String))
  if (images.length) n.images = images

  // Contacts — raw + normalized forms (needed by dedup/commit)
  if (raw.email || raw.phone || raw.website || raw.url) {
    const phone   = raw.phone ? String(raw.phone).trim() : null
    const email   = raw.email ? String(raw.email).trim() : null
    // raw.url is the page the item was found on (a listing site such as
    // misterbandb or display-magazin), never the entity's own website. It
    // stays in n.urls as provenance.
    const website = raw.website ? String(raw.website).trim() : null
    n.contacts = {
      phone, email, website,
      phone_e164:     normalizePhone(phone),
      email_lower:    normalizeEmail(email),
      website_domain: extractDomain(website),
    }
  }

  if (entityType === 'venue' || entityType === 'event' || entityType === 'place') {
    n.name_normalized = normalizeName(n.name as string)
    if (raw.category || raw.categories) {
      const rawCategory = Array.isArray(raw.categories)
        ? String(raw.categories[0] ?? '')
        : String(raw.category ?? '')
      // Only the VENUE branch is coerced to a vocabulary: venues.category is
      // CHECK-constrained (venues_category_check), events are not and their
      // category vocabulary is unrelated.
      //
      // Lower-casing alone was not enough. A community submitter typing
      // "nightclub" produced a value no member matches; pipeline-validate
      // approved the row anyway, and commit_venue_staging_item then rejected
      // it on the constraint. commit degrades an unmapped value to 'other' as
      // a backstop (20260915131700), but doing it HERE keeps the MEANING —
      // 'nightclub' becomes 'club' instead of being flattened to 'other'.
      n.category =
        entityType === 'venue' ? normalizeVenueCategory(rawCategory) : rawCategory.toLowerCase()
    }
  }

  // Community event submissions: keep the venue and time zone. The scan results
  // screen and source-community-submissions set our own venue id and the
  // place's time zone; commit_event_staging_item reads both from here, and
  // without them the event was published unlinked from its venue, city and
  // country. Only community rows: another source's venue_id is its own id.
  if (entityType === 'event' && raw._submission_id) {
    if (typeof raw.venue_id === 'string' && UUID_RE.test(raw.venue_id)) n.venue_id = raw.venue_id
    if (isValidTimeZone(raw.timezone)) n.timezone = raw.timezone
  }

  // Accommodation-aware enrichment (hotels/B&Bs).
  if (entityType === 'venue') {
    const hint = String(
      raw.accommodation_type ?? raw.subcategory ?? raw.venue_subtype ?? n.category ?? ''
    )
    const at = inferAccommodationType(String(n.name ?? ''), String(n.description ?? ''), hint)
    const platformIds = normalizePlatformIds(raw.platform_ids ?? {
      airbnb:      raw.airbnb_id,
      booking:     raw.booking_id      ?? raw.booking_com_id,
      expedia:     raw.expedia_id,
      misterbnb:   raw.misterbnb_id,
      tripadvisor: raw.tripadvisor_id  ?? raw.location_id,
      google:      raw.google_place_id ?? raw.place_id,
      foursquare:  raw.fsq_id          ?? raw.foursquare_id,
      spartacus:   raw.spartacus_id,
    })
    const stars     = normalizeStarRating(raw.star_rating ?? raw.stars ?? raw.rating)
    const amenities = normalizeAmenities(raw.amenities ?? raw.features ?? raw.facilities)
    const bookingUrl = raw.booking_url ?? raw.booking_link ?? raw.reservation_url ?? null
    const markers   = detectLgbtqMarkers(n.tags, n.description)

    if (at)                              n.accommodation_type = at
    if (Object.keys(platformIds).length) n.platform_ids       = platformIds
    if (stars != null)                   n.star_rating        = stars
    if (amenities.length)                n.amenities          = amenities
    if (bookingUrl)                      n.booking_url        = String(bookingUrl).trim()
    if (markers.length)                  n.lgbtq_markers      = markers

    if (raw.is_organizer === true) n.is_organizer = true
    const handles = raw.organizer_handles
    if (handles && typeof handles === 'object' && !Array.isArray(handles)) {
      n.organizer_handles = handles
    }
  }

  if (entityType === 'country') {
    n.name_normalized = normalizeName(n.name as string)
    const code = raw.code ?? raw.cca2 ?? raw.iso_a2 ?? raw.country_code
    if (code) n.code = String(code).trim().toUpperCase()
    if (raw.capital)    n.capital    = cleanText(Array.isArray(raw.capital) ? raw.capital[0] : raw.capital)
    if (raw.population) n.population = Number(raw.population)
    if (raw.area || raw.area_km2) n.area_km2 = Number(raw.area ?? raw.area_km2)
    if (raw.currency)   n.currency   = cleanText(typeof raw.currency === 'object'
      ? (raw.currency as Record<string, unknown>).code ?? ''
      : raw.currency)
    if (raw.languages) {
      n.languages = Array.isArray(raw.languages)
        ? (raw.languages as unknown[]).map(String)
        : typeof raw.languages === 'object'
          ? Object.values(raw.languages as Record<string, unknown>).map(String)
          : [String(raw.languages)]
    }
    if (raw.timezone || raw.timezones) {
      const tz = raw.timezone ?? (Array.isArray(raw.timezones) ? raw.timezones[0] : raw.timezones)
      n.timezone = String(tz)
    }
  }

  if (entityType === 'personality') {
    n.name_normalized = normalizeName(n.name as string)

    // Dates: accept year-only (1947), full date (1947-05-12), or ISO
    n.birth_date = normalizeBirthDate(raw.birth_date ?? raw.born ?? raw.dob)
    n.death_date = normalizeBirthDate(raw.death_date ?? raw.died ?? raw.dod)
    n.is_living  = n.death_date ? false
      : (raw.is_living != null ? Boolean(raw.is_living) : true)

    // Core fields with multi-alias fallback
    const professionInput = raw.professions ?? raw.occupation ?? raw.profession
    const professionLabels = (Array.isArray(professionInput)
      ? professionInput.map(String)
      : String(professionInput ?? '').split(/[,;|/]+/))
      .map((value) => cleanText(value)).filter(Boolean)
    n.profession = professionLabels[0] ?? ''
    if (professionLabels.length > 1) {
      n.roles = [...new Set(professionLabels.slice(1).map((value) => value.toLowerCase()
        .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).filter(Boolean))]
    }
    if (professionLabels.length) n.profession_source_labels = professionLabels
    n.nationality = cleanText(raw.nationality ?? raw.citizenship ?? raw.country_of_citizenship ?? '')
    n.birth_place = cleanText(raw.birth_place ?? raw.place_of_birth ?? raw.birthplace ?? '')
    n.pronouns    = cleanText(raw.pronouns ?? raw.gender_pronouns ?? '')
    n.bio         = cleanText(raw.bio ?? raw.biography ?? '')
    n.top_book    = cleanText(raw.top_book ?? '')

    n.is_adult = Boolean(raw.is_adult ?? raw.adult ?? false)
    if (n.is_adult && Array.isArray(n.tags)) {
      n.adult_attributes = n.tags
      delete n.tags
    }

    // Image: validate scheme only
    const img = String(raw.image_url ?? raw.image ?? raw.photo ?? '').trim()
    if (img && /^https?:\/\//i.test(img) && !isKnownPlaceholderPersonalityImage(img)) {
      n.image_url = img
      n.image_status = 'needs_review'
    } else if (isKnownPlaceholderPersonalityImage(img)) {
      n.image_status = 'rejected'
      n.rejected_image_url = img
    }

    // Website
    const web = String(raw.website_url ?? raw.website ?? '').trim()
    if (web && /^https?:\/\//i.test(web)) n.website_url = web

    // Wikidata QID — strong dedup key
    const wikidata = normalizeWikidata(raw.wikidata_qid ?? raw.qid ?? raw.wikidata)
    n.wikidata_status = wikidata.wikidata_status
    if (wikidata.wikidata_qid) n.wikidata_qid = wikidata.wikidata_qid

    // External IDs → JSONB map
    const ext: Record<string, string> = {}
    for (const k of ['imdb_id', 'musicbrainz_id', 'isni', 'viaf', 'freebase_id', 'twitter', 'instagram', 'facebook']) {
      const v = String(raw[k as keyof typeof raw] ?? '').trim()
      if (v) ext[k] = v
    }
    if (Object.keys(ext).length) n.external_ids = ext

    // Fields (jsonb array of strings, no duplicates, trimmed)
    const fieldsRaw = raw.fields ?? raw.field ?? raw.interests
    if (fieldsRaw) {
      const legacy = normalizeLegacyPersonalityFields(fieldsRaw)
      n.fields = legacy.fields
      if (legacy.affiliations.length) n.affiliations = legacy.affiliations
      if (legacy.rejected.length) n.fields_quarantine = legacy.rejected
    }

    // Social links
    const social: Record<string, string> = {}
    for (const k of ['twitter', 'instagram', 'facebook', 'youtube', 'tiktok', 'linkedin']) {
      const v = String((raw as Record<string, unknown>)[`${k}_url`] ?? (raw as Record<string, unknown>)[k] ?? '').trim()
      if (v && /^https?:\/\//i.test(v)) social[k] = v
    }
    if (Object.keys(social).length) n.social_links = social

    // LGBTI connection — controlled vocab only (audit C-2/H-5). Never let an
    // uncontrolled free-text identity label through; anything off-vocab is
    // coerced to the non-asserting 'unclear' and the raw value is preserved in
    // lgbti_details for the human-review trail. Empty stays null ("no claim").
    const conn = coerceLgbtiConnection(raw.lgbti_connection ?? raw.lgbtq_connection)
    n.lgbti_connection = conn.value
    n.lgbti_details = cleanText(raw.lgbti_details ?? raw.lgbtq_details ?? conn.rawOffVocab ?? '')

    // Default visibility/verification (overridden by review-gate later)
    n.visibility          = raw.visibility ?? 'draft'
    n.verification_status = raw.verification_status ?? 'pending'
    n.is_featured         = Boolean(raw.is_featured ?? false)
  }

  if (entityType === 'city') {
    n.name_normalized = normalizeName(n.name as string)
    if (raw.population)  n.population  = Number(raw.population)
    if (raw.area_km2)    n.area_km2    = Number(raw.area_km2)
    if (raw.timezone)    n.timezone    = String(raw.timezone)
    if (raw.region_name || raw.state || raw.admin1) {
      n.region_name = cleanText(raw.region_name ?? raw.state ?? raw.admin1)
    }
  }

  // Social links — generic extraction for ALL entity types. Fuses nested social
  // objects, schema.org sameAs, platform-named raw fields, and any social URLs
  // found in the description. Builds the normalized social_links jsonb map.
  {
    const candidates: Record<string, string> = {}
    // Nested social objects already present on the raw/normalized record.
    for (const obj of [raw.social_links, raw.social, raw.social_media, raw.organizer_handles, n.social_links]) {
      Object.assign(candidates, normalizeSocialLinks(obj as Record<string, unknown> | null))
    }
    // schema.org sameAs (set by extension / extract worker / scrapers).
    const sameAs = (raw as Record<string, unknown>).sameAs ?? (raw as Record<string, unknown>).same_as
    if (Array.isArray(sameAs)) {
      for (const u of sameAs) {
        const key = detectPlatform(String(u))
        if (key && key !== 'website') candidates[key] ??= canonicalizeUrl(key, String(u))
      }
    }
    // Platform-named raw fields (instagram, twitter_url, …).
    for (const k of ['instagram', 'facebook', 'twitter', 'x', 'tiktok', 'youtube', 'linkedin', 'threads', 'bluesky', 'telegram', 'mastodon']) {
      const v = String((raw as Record<string, unknown>)[`${k}_url`] ?? (raw as Record<string, unknown>)[k] ?? '').trim()
      if (!v || !/^https?:\/\//i.test(v)) continue
      const key = detectPlatform(v)
      if (key && key !== 'website') candidates[key] ??= canonicalizeUrl(key, v)
    }
    // Free-text scan of the description (lowest priority — does not override above).
    for (const [key, url] of Object.entries(extractSocialUrlsFromText(String(n.description ?? '')))) {
      candidates[key] ??= url
    }
    if (Object.keys(candidates).length) n.social_links = candidates
  }

  n.metadata = { ...raw }
  return n
}

function cleanText(v: unknown): string {
  if (!v) return ''

  let s = String(v)
    // L-2 (audit 2026-06-05): canonical Unicode form + strip invisible zero-width
    // codepoints (ZWSP/ZWNJ/ZWJ/BOM) that defeat dedup/search and hide in text.
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')

  let prev: string
  do {
    prev = s
    s = s.replace(/<[^>]+>/g, '')
  } while (s !== prev)

  return s.trim()
}

function normalizeDate(v: unknown): string | null {
  if (!v) return null
  try {
    const d = new Date(String(v))
    return isNaN(d.getTime()) ? null : d.toISOString()
  } catch { return null }
}

/** Accept "1947", "1947-05", "1947-05-12", "+1947-05-12T00:00:00Z" (Wikidata), "-0047-01-01" (BCE → null). Returns YYYY-MM-DD. */
function normalizeBirthDate(v: unknown): string | null {
  if (!v) return null
  const s = String(v).trim()
  if (!s) return null
  // BCE dates not supported by PG date type without era handling — drop.
  if (s.startsWith('-')) return null
  const stripped = s.replace(/^\+/, '').replace(/T.*$/, '')
  // Year-only → Jan 1. Exactly four digits: a 3-digit value is not a year in
  // this corpus, it is a truncated field, an age or an id, and padStart turned
  // "947" into the year 0947.
  const yearOnly = stripped.match(/^(\d{4})$/)
  if (yearOnly) return `${yearOnly[1]}-01-01`
  // Year-month → day 1
  const ym = stripped.match(/^(\d{4})-(\d{2})$/)
  if (ym) return `${ym[1]}-${ym[2]}-01`
  // Full YYYY-MM-DD
  const ymd = stripped.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (ymd) return ymd[0]
  // No `new Date()` fallback. V8 legacy parsing accepts ambiguous strings and
  // guesses at them — "5/12/47" becomes 1947-05-12 or 2047-12-05 depending on
  // locale conventions, and toISOString() then shifts locally-parsed values by a
  // day. An unrecognised date is dropped rather than invented.
  return null
}

/**
 * Heuristic extractor for social submissions. Reads vision_summary + ocr_text
 * + raw_text + transcript_text and populates title/description/dates/location/url
 * on raw, so the standard normalizer below can pick them up. Idempotent —
 * existing fields on raw are preserved.
 */
function hydrateSocialSignalsIntoRaw(raw: Record<string, unknown>): void {
  const text = [
    raw._raw_text, raw._vision_summary, raw._ocr_text, raw._transcript_text,
  ].map((v) => (typeof v === 'string' ? v : '')).join('\n').trim()
  if (!text) return

  // Title: prefer "called \"X\"" or first quoted phrase in vision_summary.
  if (!raw.title && !raw.name) {
    const m = text.match(/called\s+"([^"]{2,80})"/i)
      ?? text.match(/"([^"]{3,80})"\s+(?:is\s+)?prominently/i)
      ?? text.match(/title\s+"([^"]{3,80})"/i)
    if (m) raw.title = m[1].trim()
  }

  // Description: take first paragraph of vision_summary, stripped of markdown.
  if (!raw.description) {
    const vs = typeof raw._vision_summary === 'string' ? raw._vision_summary : ''
    const cleaned = vs
      .replace(/\*\*[^*]+\*\*/g, '')
      .replace(/[*+#]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (cleaned) raw.description = cleaned.slice(0, 2000)
  }

  // Event dates: "Month DD, YYYY" → ISO. Picks earliest as start_date.
  const months = '(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)'
  const dateRe = new RegExp(`${months}\\s+\\d{1,2},?\\s+\\d{4}`, 'gi')
  const matches = text.match(dateRe) ?? []
  const parsedDates = matches
    .map((s) => new Date(s).getTime())
    .filter(Number.isFinite)
    .sort((a, b) => a - b)
  if (parsedDates.length && !raw.start_date) {
    raw.start_date = new Date(parsedDates[0]).toISOString()
    if (parsedDates.length > 1 && !raw.end_date) {
      raw.end_date = new Date(parsedDates[parsedDates.length - 1]).toISOString()
    }
  }

  // Location: capture city after "Month DD, YYYY: <City>" patterns. Prefer
  // first occurrence (matches first date row).
  if (!raw.city) {
    const cityRe = new RegExp(`${months}\\s+\\d{1,2},?\\s+\\d{4}\\s*[:\\-–]\\s*([A-Z][A-Za-zÀ-ÿ' .-]{2,40})`, 'i')
    const cm = text.match(cityRe)
    if (cm) raw.city = cm[1].trim().replace(/\s+/g, ' ')
  }

  // URL: first http(s) or www.X link in text → normalize to https://.
  if (!raw.url && !raw.website) {
    const um = text.match(/https?:\/\/[^\s"<>)]+/i) ?? text.match(/\bwww\.[A-Za-z0-9.-]+\.[a-z]{2,}\b/i)
    if (um) {
      const u = um[0]
      // A link written in the submitted text is the organiser's, not the page
      // the text came from.
      raw.website = u.startsWith('http') ? u : `https://${u}`
    }
  }
}

/**
 * Forward-geocode a free-form address via Photon (_shared/photon-client.ts). Returns null on any failure.
 *
 * Photon returns state / postcode / countrycode in the SAME response as the
 * coordinates, so we hand them back too — filling them costs zero extra
 * requests. This used to discard them, which is why staged rows kept arriving
 * without a postal code even when a geocode had just succeeded.
 */
async function geocodeAddress(query: string): Promise<
  { lat: number; lng: number; state: string | null; postcode: string | null; countrycode: string | null } | null
> {
  try {
    const res = await photonSearch(query, { caller: 'pipeline-normalize', limit: 1, lang: 'en', signal: AbortSignal.timeout(4000) })
    if (!res.ok) return null
    const j = res.data as {
      features?: Array<{
        geometry?: { coordinates?: number[] }
        properties?: { state?: string; postcode?: string; countrycode?: string }
      }>
    }
    const feature = j.features?.[0]
    const coords = feature?.geometry?.coordinates
    if (!coords || coords.length < 2) return null
    const [lng, lat] = coords
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
    const p = feature?.properties ?? {}
    return {
      lat,
      lng,
      state: p.state?.trim() || null,
      postcode: p.postcode?.trim() || null,
      countrycode: p.countrycode?.trim().toUpperCase().slice(0, 2) || null,
    }
  } catch { return null }
}
