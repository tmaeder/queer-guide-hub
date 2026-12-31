import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import { writeToStaging } from '../_shared/source-adapter.ts'
import type { RawItem, NormalizedItem } from '../_shared/source-adapter.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import { normalizeVenueCategory, normalizeIso2Country } from '../_shared/venue-category.ts'
import { osmAccessibility } from '../_shared/osm-accessibility.ts'
import { fetchOverpassElements } from '../_shared/overpass-fetch.ts'
import { overpassEndpoint } from './endpoint.ts'
import { discoverCandidates, refreshCity } from './live-fallback.ts'
import { osmAddressExtra } from './osm-address.ts'

// Source: OpenStreetMap (Overpass API) — LGBTQ+ venues
// Queries OSM for nodes/ways tagged lgbtq=yes or similar identifiers
// in top LGBTQ+ cities. No API key required.

const UA = 'QueerGuideBot/1.0 (https://queer.guide; contact@queer.guide)'
const OVERPASS_PER_CALL_MS = 15_000
const WALL_CLOCK_LIMIT_MS = 90_000

/**
 * Fetch one city's LGBTQ+ features. `null` means UNKNOWN and the caller skips.
 *
 * This used to `return json.elements ?? []` on any `res.ok`, so Overpass's own
 * timeout signal (HTTP 200 carrying a `remark`) staged as "this city has no
 * queer venues". The bboxes here are whole metros against a 20s query timeout,
 * so that is the expected failure for London or New York, not an edge case.
 */
async function fetchOverpassCity(query: string, city: string, remainingMs: number): Promise<unknown[] | null> {
  const { elements } = await fetchOverpassElements(overpassEndpoint(Deno.env.get('OVERPASS_API_URL')), query, {
    perCallMs: Math.min(OVERPASS_PER_CALL_MS, remainingMs),
    attempts: 1,
    userAgent: UA,
    label: `${city}:`,
  })
  return elements
}

// OSM tags that indicate LGBTQ+ relevance
const LGBT_OVERPASS_QUERY = `
[out:json][timeout:20];
(
  node["lgbtq"~"yes|primary|only"]["amenity"]({{bbox}});
  node["gay"="yes"]["amenity"]({{bbox}});
  node["lesbian"="yes"]["amenity"]({{bbox}});
  node["lgbtq:primary"="yes"]({{bbox}});
  node["community"="lgbtq"]({{bbox}});
  node["lgbtq"~"yes|primary|only"]["tourism"]({{bbox}});
  node["gay"="yes"]["tourism"]({{bbox}});
);
out body;
`

// Top LGBTQ+ cities with bounding boxes [south, west, north, east]
const CITIES: Array<{ name: string; bbox: [number, number, number, number] }> = [
  { name: 'Berlin',        bbox: [52.338, 13.088, 52.675, 13.761] },
  { name: 'Amsterdam',     bbox: [52.278, 4.729,  52.431, 5.079]  },
  { name: 'Barcelona',     bbox: [41.320, 2.052,  41.468, 2.228]  },
  { name: 'London',        bbox: [51.384, -0.489, 51.617, 0.236]  },
  { name: 'Paris',         bbox: [48.815, 2.224,  48.902, 2.470]  },
  { name: 'New York',      bbox: [40.477, -74.259, 40.916, -73.700] },
  { name: 'San Francisco', bbox: [37.632, -122.514, 37.930, -122.355] },
  { name: 'Sydney',        bbox: [-34.173, 150.502, -33.578, 151.343] },
  { name: 'Bangkok',       bbox: [13.494, 100.326, 13.957, 100.937] },
  { name: 'Toronto',       bbox: [43.573, -79.640, 43.855, -79.122] },
  { name: 'Madrid',        bbox: [40.311, -3.888, 40.644, -3.517] },
  { name: 'São Paulo',     bbox: [-23.688, -46.826, -23.356, -46.364] },
  { name: 'Cape Town',     bbox: [-34.358, 18.295, -33.743, 18.945] },
  { name: 'Tel Aviv',      bbox: [31.968, 34.720, 32.131, 34.851] },
  { name: 'Montreal',      bbox: [45.400, -73.971, 45.705, -73.476] },
]

// OSM amenity/tourism tag -> venues.category. Values MUST be members of the
// vocabulary in _shared/venue-category.ts; `community-center` with a hyphen
// lived here and had every such row rejected at commit by
// venues_category_check (203 of 381 osm rows, 53%). normalizeVenueCategory()
// below now backstops this map, so a typo degrades to 'other' instead of
// dropping the row.
const AMENITY_TO_CATEGORY: Record<string, string> = {
  bar: 'bar', pub: 'bar', nightclub: 'club', restaurant: 'restaurant',
  cafe: 'cafe', fast_food: 'cafe', community_centre: 'community_center',
  sauna: 'sauna', cinema: 'theater', library: 'other', theatre: 'theater',
  hotel: 'hotel', hostel: 'hotel', guest_house: 'hotel',
  shop: 'shop', boutique: 'shop', toilets: 'toilet',
}

function osmToNormalized(el: Record<string, unknown>, city: string): NormalizedItem {
  const tags = (el.tags ?? {}) as Record<string, string>
  const id = `osm-${el.type ?? 'node'}-${el.id}`
  const name = tags.name ?? tags['name:en'] ?? id
  const lat = el.lat as number | undefined
  const lon = el.lon as number | undefined
  const amenity = tags.amenity ?? tags.tourism ?? ''
  const category = normalizeVenueCategory(AMENITY_TO_CATEGORY[amenity] ?? amenity)

  const osmTags: string[] = ['osm']
  if (tags.lgbtq === 'primary' || tags['lgbtq:primary'] === 'yes') osmTags.push('lgbtq-primary')
  if (tags.gay === 'yes') osmTags.push('gay')
  if (tags.lesbian === 'yes') osmTags.push('lesbian')
  if (tags.outdoor_seating === 'yes') osmTags.push('outdoor-seating')

  // Accessibility leaves through its own channel, NOT through `tags`. The old
  // line here pushed 'wheelchair-accessible' into osmTags on `wheelchair === 'yes'`
  // alone: it read one of OSM's four values, and normalize_venue_tags() (the
  // controlled QUEER vocabulary) then default-rejected the slug at commit, so
  // the claim never reached a venue at all. Hence 0 venues carrying it.
  const accessibility = osmAccessibility(tags)

  const relevanceEvidence = el.relevance_evidence as { source_url?: string } | undefined
  const website = tags.website ?? tags['contact:website'] ?? tags.url ?? relevanceEvidence?.source_url ?? ''
  const phone   = tags.phone ?? tags['contact:phone'] ?? ''
  const email   = (tags.email ?? tags['contact:email'] ?? '').split(';')[0].trim()
  const address = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ')

  return {
    entityType:  'venue',
    sourceId:    id,
    sourceName:  'osm',
    name,
    description: tags.description ?? '',
    category,
    venue_type:  amenity,
    location: {
      lat:      lat ?? null,
      lng:      lon ?? null,
      address,
      city:     tags['addr:city'] ?? city,
      // undefined, never '': venues_country_iso2_check allows NULL but not ''.
      country:  normalizeIso2Country(tags['addr:country']),
      postcode: tags['addr:postcode'] ?? '',
      // The parts as OSM tags them, so the page can print the address in the
      // country's own order (the `address` line above is always number-first).
      street: tags['addr:street'] || undefined,
      house_number: tags['addr:street'] ? tags['addr:housenumber'] || undefined : undefined,
      address_extra: tags['addr:street'] ? osmAddressExtra(tags) : undefined,
    },
    urls:     website ? [website] : [],
    contacts: { phone, website, email },
    tags:     osmTags,
    accessibility_attributes: accessibility,
    metadata: {
      osm_id:      el.id,
      osm_type:    el.type,
      osm_amenity: amenity,
      osm_tags:    tags,
      data_source: 'osm',
      import_provenance: el.import_provenance,
      relevance_evidence: el.relevance_evidence,
      osm_version: el.version,
      osm_timestamp: el.timestamp,
    },
  } as NormalizedItem
}

Deno.serve(withErrorReporting('source-osm-venue', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const _auth = await requireInternalOrAdmin(req, getServiceClient()); if (_auth instanceof Response) return _auth
  const supabase = getServiceClient()

  try {
    const body   = await req.json().catch(() => ({}))
    const dryRun = body.dry_run === true
    const limit = Math.min(500, Math.max(1, Math.trunc(Number(body.batch_size) || 500)))
    const pipelineRunId = body.pipeline_run_id as string | undefined
    const nodeId        = body.node_id as string | undefined

    const allItems: RawItem[] = []
    const deadline = Date.now() + WALL_CLOCK_LIMIT_MS
    let citiesQueried = 0
    // Cities Overpass never actually answered for. Counted separately because
    // `cities_queried: 15, items: 0` reads identically whether the corpus is
    // stable or every single query timed out, and those need different responses.
    let citiesUnknown = 0
    let overpassUnavailable = false
    let discovery: Awaited<ReturnType<typeof discoverCandidates>> | undefined
    let fallbackCities = 0
    let fallbackUnavailable = false

    // Shuffle so that we don't always time out on the same trailing cities
    const requestedCity = typeof body.city === 'string' ? body.city.trim().toLowerCase() : undefined
    const selectedCities = requestedCity ? CITIES.filter(city => city.name.toLowerCase() === requestedCity) : CITIES
    if (!selectedCities.length) return jsonResponse({ success: false, error: 'unsupported_city' }, 400, req)
    const cityOrder = [...selectedCities].sort(() => Math.random() - 0.5)

    for (const city of cityOrder) {
      if (allItems.length >= limit) break
      const remainingMs = deadline - Date.now()
      if (remainingMs <= 0) {
        console.warn(`OSM wall-clock reached after ${citiesQueried} cities`)
        break
      }
      const bbox = city.bbox.join(',')
      const query = LGBT_OVERPASS_QUERY.replace(/\{\{bbox\}\}/g, bbox)

      let elements = overpassUnavailable ? null : await fetchOverpassCity(query, city.name, remainingMs)
      if (!elements) {
        // Stop hammering an unavailable public provider; reserve the run budget
        // for discovery + small authoritative multi-node reads instead.
        overpassUnavailable = true
        if (!fallbackUnavailable && Date.now() < deadline) {
          try {
            discovery ??= await discoverCandidates(deadline)
            elements = await refreshCity(discovery, city, deadline)
            if (elements) fallbackCities++
          } catch {
            console.warn('OSM live fallback unavailable')
            fallbackUnavailable = true
          }
        }
      }
      citiesQueried++
      if (!elements) { citiesUnknown++; continue }

      for (const el of elements) {
        const e = el as Record<string, unknown>
        const tags = (e.tags ?? {}) as Record<string, string>
        if (!tags.name) continue // skip unnamed features
        allItems.push({ sourceId: `osm-${e.type ?? 'node'}-${e.id}`, data: { el: e, city: city.name } })
        if (allItems.length >= limit) break
      }
    }

    if (citiesQueried === 0 || citiesUnknown === citiesQueried) {
      return jsonResponse({
        success: false, error: 'overpass_unavailable',
        items: 0, items_total: 0, items_processed: 0, items_succeeded: 0,
        cities_queried: citiesQueried,
        cities_unknown: citiesUnknown, verified_seed_items: allItems.filter(item => (item.data.el as Record<string, unknown>)?.relevance_evidence).length, fallback_cities: fallbackCities, coverage: discovery ? 'discovery_candidates_live_refreshed' : 'overpass', dry_run: dryRun,
      }, 503, req)
    }

    if (dryRun) {
      return jsonResponse({ success: true, items: allItems.length, cities_queried: citiesQueried, cities_unknown: citiesUnknown, verified_seed_items: allItems.filter(item => (item.data.el as Record<string, unknown>)?.relevance_evidence).length, fallback_cities: fallbackCities, coverage: discovery ? 'discovery_candidates_live_refreshed' : 'overpass', dry_run: true }, 200, req)
    }

    // Stage through the shared adapter contract. The hand-rolled bulk upsert
    // this replaces failed EVERY row while returning HTTP 200 (so the cron
    // read "succeeded" and staged nothing — 120/120 failed, measured
    // 2026-08-09): it never set `source_type` (NOT NULL), and its
    // onConflict:'source_name,source_entity_id' matches no unique index
    // (42P10) — the real ones are keyed on idempotency_key / payload_hash.
    // writeToStaging owns all of that, plus batch-level sourceId dedup.
    const written = dryRun ? 0 : await writeToStaging(
      supabase,
      {
        name: 'osm',
        entityType: 'venue',
        fetch: () => Promise.resolve(allItems),
        normalize: (raw: RawItem) => {
          const d = raw.data as { el: Record<string, unknown>; city: string }
          return osmToNormalized(d.el, d.city)
        },
        getSourceId: (raw: RawItem) => {
          const d = raw.data as { el: Record<string, unknown> }
          return `osm-${d.el?.type ?? 'node'}-${d.el?.id}`
        },
      },
      allItems,
      { targetTable: 'venues', batchSize: limit, dryRun, pipelineRunId, nodeId },
    )

    return jsonResponse({
      success: true,
      items: written,
      items_total: allItems.length,
      items_processed: written,
      items_succeeded: written,
      // Already-seen OSM ids are skipped by the adapter's idempotency, not
      // failures — report the shortfall as skipped so a green run with a
      // stable corpus can't look like a broken one.
      items_skipped: allItems.length - written,
      items_failed: 0,
      cities_queried: citiesQueried,
      cities_unknown: citiesUnknown,
      fallback_cities: fallbackCities,
      verified_seed_items: allItems.filter(item => (item.data.el as Record<string, unknown>)?.relevance_evidence).length,
      coverage: discovery ? 'discovery_candidates_live_refreshed' : 'overpass',
      discovery_snapshot: discovery?.snapshot,
      dry_run: dryRun,
    }, 200, req)
  } catch (error) {
    console.error('source-osm-venue:', error)
    return errorResponse((error as Error).message, 500, req)
  }
}))
