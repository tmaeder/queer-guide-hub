import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import type { SourceAdapter, RawItem, NormalizedItem, AdapterConfig } from '../_shared/source-adapter.ts'
import { writeToStaging } from '../_shared/source-adapter.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import { normalizeVenueCategory } from '../_shared/venue-category.ts'
import { cityLookupCandidates } from '../_shared/city-name-normalize.ts'
import {
  parseEvent, parseLocation, urlsFromAgenda, urlsFromSitemap,
  type GbEvent, type GbVenue,
} from '../_shared/gaybasel-parse.ts'

// ============================================================
// Source: gaybasel.org — Basel's queer culture platform
//
// THIS IS PRIMARILY A VENUE SOURCE. `sitemap.xml` holds 1,113 URLs, of which
// 544 are `/locations/<id>/<slug>` and only SEVEN are `/events/<id>/<slug>`.
// The events are worth having (they are the live Basel agenda and carry clean
// schema.org with real offsets), but the 544 venue records — each with the
// site's own numeric id, an address and, on ~60%, coordinates — are why this
// source earns a cron.
//
// Venues are therefore fetched as a FIRST-CLASS batch from the sitemap, not
// derived from the events the way source-eventfrog and source-milchjugend do
// it: deriving would yield the 5 venues those 7 events happen to name and
// discard the other 539.
//
// EVERY UNKNOWN PATH RETURNS HTTP 200. The soft-404 shell is byte-identical
// across `/events/list`, `/api/events` and any dead id, and the sitemap does
// contain ids that no longer resolve — so `res.ok` is worthless and the parser
// gates on a detail-view marker instead. Without that, this function would
// report success while writing nothing.
//
// TRI-BORDER. GayBasel lists CH, DE and FR venues (measured: 3 of 46 sampled
// are in Freiburg im Breisgau). Coordinates are validated against the
// tri-border box, never against Switzerland alone.
//
// IDENTITY is the site's numeric id, taken from the URL. Events and venues
// share one `source_name` namespace, so they are prefixed apart.
//
// PAGINATION BUDGET. 544 location pages at ~12 KB is the whole cost, and they
// change rarely — hence weekly, and hence `batch_size` defaulting to the full
// set so a run is complete rather than perpetually re-reading the head.
// ============================================================

const SITEMAP = 'https://www.gaybasel.org/sitemap.xml'
const UA = 'Mozilla/5.0 (compatible; QueerGuideBot/1.0; +https://queer.guide)'

/** See source-display-magazin for why `location` is widened separately. */
type StagedItem = Omit<NormalizedItem, 'location'> &
  Record<string, unknown> & {
    location?: NonNullable<NormalizedItem['location']> & Record<string, unknown>
  }

async function getText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xml' } })
  if (!res.ok) throw new Error(`gaybasel ${res.status} for ${url}`)
  return await res.text()
}

/**
 * The agenda feed, asked for the way the site's own /events page asks for it.
 * Without these headers the edge runtime was answered with an HTML page
 * (2026-12-25) although the same URL returns JSON elsewhere.
 */
async function getAgendaJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json, text/javascript, */*; q=0.01', 'X-Requested-With': 'XMLHttpRequest', Referer: 'https://www.gaybasel.org/events' },
  })
  const text = await res.text()
  if (!res.ok || !text.trimStart().startsWith('{')) {
    throw new Error(`gaybasel agenda ${res.status} ${res.headers.get('content-type')}: ${text.slice(0, 120).replace(/\s+/g, ' ')}`)
  }
  return JSON.parse(text)
}

/** `resolvedCountry` is attached to the parsed venue after the batch lookup. */
type MaybeCountry = GbVenue & { resolvedCountry?: string | null }

/**
 * Country from the CITY, resolved against our own `cities` table — not from a
 * coordinate, and not from a bounding box.
 *
 * The first version of this function left `country` NULL on every venue,
 * reasoning that a point kilometres from the CH/DE/FR corner cannot settle it.
 * That was right about coordinates and wrong about the outcome: `W_NO_COUNTRY`
 * is the third warning alongside `W_NO_CONTACT` and `W_SHORT_DESCRIPTION`, which
 * is exactly `pipeline-validate`'s threshold — so all 540 venues landed in
 * `needs_review` and none could commit.
 *
 * The city settles what the coordinate cannot. Measured over the live corpus,
 * every city present resolves to exactly ONE tri-border country:
 * Basel(352)->CH, Zürich(43)->CH, Bern(11)->CH, Luzern(8)->CH,
 * Freiburg(8)->**DE**, Lörrach(6)->**DE**. The German towns resolve correctly,
 * which a Switzerland-only rule would have got wrong.
 *
 * The uniqueness requirement is load-bearing: a name matching two of the three
 * countries yields NULL rather than a coin flip, which is the same rule the rest
 * of this codebase applies to same-name places.
 */
async function resolveCountriesByCity(
  supabase: ReturnType<typeof getServiceClient>,
  cities: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const given = [...new Set(cities.map((c) => c.trim()).filter(Boolean))]
  if (!given.length) return out

  // Each given name expands to its district-stripped candidates, most-specific
  // first. Added 2026-10-04: the exact-name lookup alone resolved 0 of the 27
  // `W_NO_COUNTRY` rows then sitting in the governance queue, because the feed
  // spells the tail of its distribution as a compound — "Basel-Stadt" (a
  // canton), "Zürich-Altstetten", "Lörrach-Stetten", "Stuttgart Feuerbach".
  // Four of those resolve off their head and all four are correct, incl. the
  // two German ones. See cityLookupCandidates for why the hyphen and the space
  // are not treated alike.
  const candidatesByCity = new Map<string, string[]>()
  const wanted = new Set<string>()
  for (const name of given) {
    const candidates = cityLookupCandidates(name)
    candidatesByCity.set(name.toLowerCase(), candidates)
    for (const c of candidates) wanted.add(c)
  }
  if (!wanted.size) return out

  const { data, error } = await supabase
    .from('cities')
    .select('name, countries!inner(code)')
    .in('name', [...wanted])
    .in('countries.code', ['CH', 'DE', 'FR'])
  if (error || !data) return out

  const byCity = new Map<string, Set<string>>()
  for (const row of data as { name: string; countries: { code: string } | { code: string }[] }[]) {
    const codes = Array.isArray(row.countries) ? row.countries : [row.countries]
    const key = row.name.toLowerCase()
    const set = byCity.get(key) ?? new Set<string>()
    for (const c of codes) if (c?.code) set.add(c.code)
    byCity.set(key, set)
  }

  // Walk each given name's candidates in order and take the FIRST that resolves
  // to exactly one country. The uniqueness requirement is load-bearing and is
  // what bounds the cost of a wrong head: a candidate matching two of the three
  // countries yields nothing rather than a coin flip, which is the same rule the
  // rest of this codebase applies to same-name places.
  for (const [original, candidates] of candidatesByCity) {
    for (const candidate of candidates) {
      const codes = byCity.get(candidate.toLowerCase())
      if (codes?.size === 1) { out.set(original, [...codes][0]); break }
    }
  }
  return out
}

const today = (plusYears: number) => {
  const d = new Date()
  d.setUTCFullYear(d.getUTCFullYear() + plusYears)
  return d.toISOString().slice(0, 10)
}

/**
 * Event detail URLs from the agenda feed (`/events/all.json`) for [start, end],
 * skipping `offset` and taking at most `limit`. The feed is date-ascending, so
 * offset/limit is a stable slice for an archive backfill. The sitemap lists
 * only the few events the homepage features (9 of 28 upcoming, measured
 * 2026-12-25); the cron still unions it, which costs one request.
 */
async function eventUrls(o: { start: string; end: string; offset: number; limit: number; sitemap: boolean }): Promise<string[]> {
  const urls = new Set<string>()
  let next: string | null =
    `https://www.gaybasel.org/events/all.json?start=${o.start}&end=${o.end}&location=0&limit=100&offset=${o.offset}`
  try {
    while (next && urls.size < o.limit) {
      const page = urlsFromAgenda(await getAgendaJson(next))
      if (!page.events.length) break
      for (const u of page.events) if (urls.size < o.limit) urls.add(u)
      next = page.next
    }
  } catch (e) {
    // The site's bot protection answers the edge runtime 403 on this feed
    // (2026-12-25). The cron then keeps its sitemap events and its venues
    // rather than failing the whole run; a backfill slice has nothing else
    // to fall back to, so it fails.
    if (!o.sitemap) throw e
    console.warn(`source-gaybasel agenda feed unavailable: ${(e as Error).message}`)
  }
  if (o.sitemap) for (const u of urlsFromSitemap(await getText(SITEMAP)).events) urls.add(u)
  return [...urls]
}

/** Detail pages, five at a time. */
async function fetchEvents(urls: string[]): Promise<RawItem[]> {
  const items: RawItem[] = []
  for (let i = 0; i < urls.length; i += 5) {
    await Promise.all(urls.slice(i, i + 5).map(async (url) => {
      try {
        const parsed = parseEvent(await getText(url), url)
        // null means the soft-404 shell, or a row commit would RAISE on.
        if (parsed) items.push({ sourceId: `event-${parsed.id}`, data: parsed as unknown as Record<string, unknown> })
      } catch (e) {
        console.warn(`source-gaybasel event ${url}: ${(e as Error).message}`)
      }
    }))
  }
  return items
}

const eventAdapter: SourceAdapter = {
  name: 'gaybasel',
  entityType: 'event',

  async fetch(config: AdapterConfig): Promise<RawItem[]> {
    return fetchEvents(await eventUrls({ start: today(0), end: today(2), offset: 0, limit: config.batchSize, sitemap: true }))
  },

  getSourceId: (raw) => String(raw.sourceId),

  normalize(raw: RawItem): NormalizedItem {
    const e = raw.data as unknown as GbEvent
    const item: StagedItem = {
      entityType: 'event',
      sourceId: `event-${e.id}`,
      sourceName: 'gaybasel',
      name: e.title,
      title: e.title,
      description: e.description ?? undefined,
      // The site publishes no category taxonomy; 'other' is the honest value
      // rather than a guess inferred from the title.
      event_type: 'other',
      start_date: e.start,
      end_date: e.end,
      dates: { start: e.start, end: e.end ?? undefined },
      venue_name: e.venueName,
      website: e.url,
      ticket_url: e.url,
      location: {
        address: e.street ?? undefined,
        city: e.city ?? undefined,
        postal_code: e.postal ?? undefined,
        // Always sent beside `city`: commit resolves country first and scopes
        // the city lookup by it, so omitting it invites a same-name collision.
        country: e.country ?? undefined,
        timezone: 'Europe/Zurich',
      },
      images: e.image ? [e.image] : [],
      tags: ['lgbtq'],
      urls: [e.url],
      metadata: { source: 'gaybasel', url: e.url, gaybasel_event_id: e.id },
    }
    return item
  },
}

const venueAdapter: SourceAdapter = {
  name: 'gaybasel',
  entityType: 'venue',

  async fetch(config: AdapterConfig): Promise<RawItem[]> {
    const { locations } = urlsFromSitemap(await getText(SITEMAP))
    const items: RawItem[] = []
    for (const url of locations.slice(0, config.batchSize)) {
      try {
        const parsed = parseLocation(await getText(url), url)
        // null means the shell, or the "(tba)" placeholder, which is not a place.
        if (parsed) items.push({ sourceId: `venue-${parsed.id}`, data: parsed as unknown as Record<string, unknown> })
      } catch (e) {
        console.warn(`source-gaybasel location ${url}: ${(e as Error).message}`)
      }
    }
    return items
  },

  getSourceId: (raw) => String(raw.sourceId),

  normalize(raw: RawItem): NormalizedItem {
    const v = raw.data as unknown as GbVenue
    const item: StagedItem = {
      entityType: 'venue',
      sourceId: `venue-${v.id}`,
      sourceName: 'gaybasel',
      name: v.name,
      // A directory of places that host queer culture does not say what KIND of
      // place each is (69H is a bar, Kaserne a theatre). The venue truth engine
      // votes it up once a second source corroborates.
      category: normalizeVenueCategory(null),
      location: {
        address: v.street ?? undefined,
        city: v.city ?? undefined,
        postal_code: v.postal ?? undefined,
        // Resolved from the CITY against our own `cities` table, never guessed
        // from a coordinate near a border — see resolveCountriesByCity.
        country: (v as MaybeCountry).resolvedCountry ?? undefined,
        lat: v.lat ?? undefined,
        lng: v.lng ?? undefined,
      },
      tags: ['lgbtq'],
      metadata: {
        source: 'gaybasel',
        url: v.url,
        gaybasel_location_id: v.id,
        address_line: [v.name, v.street, [v.postal, v.city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
      },
    }
    return item
  },
}

Deno.serve(withErrorReporting('source-gaybasel', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const _auth = await requireInternalOrAdmin(req, getServiceClient()); if (_auth instanceof Response) return _auth
  const supabase = getServiceClient()
  try {
    const body = await req.json().catch(() => ({}))
    const config: AdapterConfig = {
      // Defaults to the whole sitemap: 544 locations is the entire cost, and a
      // smaller cap would re-read the same head every week forever.
      batchSize: body.limit ?? body.batch_size ?? 600,
      dryRun: body.dry_run ?? body.dryRun ?? false,
      pipelineRunId: body.pipeline_run_id,
      nodeId: body.node_id,
    }

    // Archive backfill: `events_start` (YYYY-MM-DD) selects an offset/limit
    // slice of the agenda instead of the upcoming window; `skip_venues` leaves
    // the 544 location pages to the weekly run.
    const rawEvents = typeof body.events_start === 'string'
      ? await fetchEvents(await eventUrls({
        start: body.events_start,
        end: typeof body.events_end === 'string' ? body.events_end : today(2),
        offset: Math.max(0, Number(body.events_offset) || 0),
        limit: Math.min(200, Math.max(1, Number(body.events_limit) || 100)),
        sitemap: false,
      }))
      : await eventAdapter.fetch(config)
    const rawVenues = body.skip_venues === true ? [] : await venueAdapter.fetch(config)

    // One lookup for the whole batch (~30 distinct cities), then stamped onto
    // each parsed venue so the synchronous normalize() can read it.
    const cityCountry = await resolveCountriesByCity(
      supabase,
      rawVenues.map((r) => String((r.data as unknown as GbVenue).city ?? '')),
    )
    for (const r of rawVenues) {
      const v = r.data as unknown as MaybeCountry
      v.resolvedCountry = v.city ? (cityCountry.get(v.city.toLowerCase()) ?? null) : null
    }

    if (config.dryRun) {
      return jsonResponse({
        success: true,
        items: rawEvents.length,
        venues: rawVenues.length,
        dry_run: true,
        sample: rawEvents.slice(0, 2).map((r) => eventAdapter.normalize(r)),
        venue_sample: rawVenues.slice(0, 2).map((r) => venueAdapter.normalize(r)),
      }, 200, req)
    }

    const events = await writeToStaging(supabase, eventAdapter, rawEvents, { ...config, targetTable: 'events' })
    const venues = await writeToStaging(supabase, venueAdapter, rawVenues, {
      ...config,
      targetTable: 'venues',
      entityType: 'venue',
    })

    return jsonResponse({
      success: true,
      items: events + venues,
      items_total: rawEvents.length + rawVenues.length,
      items_processed: events + venues,
      items_succeeded: events + venues,
      items_failed: 0,
      events,
      venues,
    }, 200, req)
  } catch (error) {
    return errorResponse((error as Error).message, 500, req)
  }
}))
