// ============================================================
// Agenda feeds — one importer for many small queer event calendars.
//
// Each calendar is a row in public.event_agenda_feeds naming an ADAPTER, so a
// new calendar on a known platform is a data change, not a new edge function:
//
//   tribe            WordPress "The Events Calendar" REST API
//                    (/wp-json/tribe/events/v1/events). 360.ch, Zurich Pride.
//   squarespace      a Squarespace events collection read with ?format=json.
//                    Queer Social Club Portland / Seattle.
//   ics              a public iCalendar feed (Google Calendar "public/basic.ics").
//   jsonld_itemlist  a listing page whose JSON-LD ItemList links detail pages
//                    that each carry a schema.org Event. justboys.at.
//   llm_page         everything else: the extract worker reads the page (with
//                    Browser Rendering when `render` is set) and an LLM turns
//                    the text into event rows. Used only where the site has no
//                    structured data at all.
//
// NO DUPLICATES is the design constraint, at three levels:
//   1. Identity inside a feed is the platform's own id (tribe post id,
//      Squarespace item id, ICS UID + instance, the detail URL). The LLM
//      adapter has no id, so its key is the normalised title + LOCAL start
//      date, and the LLM is only called when the page text changed since the
//      last run (feed.last_content_hash) — re-asking an unchanged page could
//      only produce the same events under slightly different spellings.
//   2. Staging is written in refresh mode: a known source id updates its row
//      instead of inserting a second one.
//   3. Across feeds and sources, every row still goes through the standard
//      pipeline-deduplicate stage and the nightly dedup sweep, which merge the
//      same event listed by two calendars (same title, same instant, same city).
//   Calendars that already have a dedicated importer (eventfrog.ch,
//   queer-kalender.nl, gayout.com) are deliberately NOT feeds here.
// ============================================================

import type { NormalizedItem } from './source-adapter.ts'
import { htmlToText, parseLocation, type IcsEvent } from './ics-parse.ts'
import { pickEventType } from './rheinfetisch-normalize.ts'
import { zonedWallTimeToUtc, isValidTimeZone } from './submission-event-time.ts'
import type { JsonLdEvent, JsonLdPlace } from './jsonld-event.ts'
import { decodeEntities } from './html-entities.ts'
import { isPinkukPreview, pinkukEventUrl, PINKUK_SOURCE } from './pinkuk-event.ts'

export type AgendaAdapter = 'tribe' | 'squarespace' | 'ics' | 'jsonld_itemlist' | 'jsonld_links' | 'llm_page' | 'sociablekit' | 'guidle' | 'opendatasoft' | 'visitberlin'

export interface AgendaFeedConfig {
  /** ISO-2 country used only when an event carries no country of its own. */
  default_country?: string
  /** City used only when an event carries no city of its own. */
  default_city?: string
  /** ics: venue for events whose iCalendar carries no LOCATION (a single-venue organisation). */
  default_venue?: string
  default_address?: string
  default_postal_code?: string
  /**
   * ics: the feed URL is an HTML page linking one .ics per event; fetch every
   * link whose PATH matches this pattern (query strings kept, e.g. ?event-id=).
   */
  ics_link_pattern?: string
  /** Drop entries whose title matches this (case-insensitive): closures, opening hours. */
  exclude_title_pattern?: string
  /** Remove the part of each title matching this (case-insensitive), e.g. a venue and date suffix. */
  title_strip_pattern?: string
  /** IANA zone for local wall times the source prints without an offset. */
  timezone?: string
  /** Stage the platform's venue records too (tribe, jsonld_links). */
  stage_venues?: boolean
  /**
   * jsonld_links: regex for the path of a detail link on the listing page
   * (e.g. "^/in/" for qmeet events). Each matching page is read for its own
   * JSON-LD Event or Place.
   */
  link_pattern?: string
  /** jsonld_links, jsonld_itemlist: query parameter for listing pages 2..n (e.g. "page"). */
  page_param?: string
  /** Number of the FIRST page in page_param's scheme (Drupal: 0). Default 1. */
  page_base?: number
  /** jsonld_links (default 10), jsonld_itemlist (default 5): listing pages to walk at most. */
  max_list_pages?: number
  /**
   * jsonld_links: also read Events published in the listing page's own JSON-LD
   * (a place page that embeds its programme). Detail links are still followed
   * when they match link_pattern; the same event is kept once.
   */
  listing_events?: boolean
  /** llm_page: fetch through Browser Rendering (JS sites, bot walls). */
  render?: boolean
  /** llm_page: read the page through Firecrawl (bot-walled sites). */
  firecrawl?: boolean
  /** llm_page: keep dates only (no clock time) — for multi-country lists. */
  date_only?: boolean
  /**
   * The list publishes estimated dates (next year's edition before the
   * organiser announced it), so its dates never count as confirmed.
   */
  dates_projected?: boolean
  /** llm_page: max text chunks sent to the model per run. */
  max_chunks?: number
  /** Characters per LLM chunk; smaller for dense listings whose answer would overflow the output budget. */
  chunk_chars?: number
  /** Keep past events (llm_page, squarespace's `past` list): a one-time archive import. */
  include_past?: boolean
  /** Page cap for paginated APIs and detail fetches. */
  max_pages?: number
  /**
   * tribe: date window sent to the API (YYYY-MM-DD). Without one The Events
   * Calendar answers only its default window: on 360.ch that was 1,045 of the
   * 2,269 upcoming events. Defaults: today .. today + 5 years.
   */
  start_date?: string
  end_date?: string
  /**
   * tribe: only these event categories (comma-separated slugs, sent as the
   * API's `categories` parameter). For a general city calendar with a queer
   * category, e.g. NOW Toronto's "slgbtq".
   */
  tribe_categories?: string
  /**
   * Keep only events whose title or description names a queer term
   * (QUEER_TERMS). For a general calendar filtered by a tag someone else
   * sets: guidle's LGBTQ+ target group also held a metal concert. Categories
   * are not read: on a tag-filtered feed they ARE the tag (Paris marks every
   * row "LGBT", including a Marais history walk), so they prove nothing.
   */
  queer_terms_required?: boolean
  /** guidle: the portal filter value, e.g. "L279289161:-120231664298894" (Zielgruppe LGBTQ+). */
  guidle_filter?: string
  /** opendatasoft: ODSQL `where` for the records API, e.g. qfap_tags like "%LGBT%". */
  ods_where?: string
  /** Extra tags for every event of this feed. */
  tags?: string[]
  /** llm_page: extra instruction for this site (e.g. what to skip). */
  hint?: string
  /**
   * llm_page: read the server HTML directly, skipping the extract worker. For
   * list pages the worker's "main content" pass throws away (gayagenda.ch
   * reduced to ~100 tokens with no events in it).
   */
  plain?: boolean
}

export interface AgendaFeed {
  slug: string
  name: string
  url: string
  adapter: AgendaAdapter
  config: AgendaFeedConfig
}

/** One event, already reduced to what every adapter can say. */
export interface AgendaEvent {
  /** 'projected' when the source only estimates the date. */
  dateStatus?: 'projected'
  /** The date as printed on the page, verified against its text. */
  dateEvidence?: string
  /** Exact detail source when the evidence does not come from the listing. */
  dateEvidenceUrl?: string
  /** Publisher's exact structured occurrence values, not inferred dates. */
  sourceOccurrence?: Record<string, unknown>
  /** Source-declared event-specific organiser information URL. */
  sourceWebsite?: string
  id: string
  title: string
  /** ISO with offset, or YYYY-MM-DD for all-day / date-only. */
  start: string
  end?: string
  description?: string
  /** The directory teaser is retained only as source evidence. */
  pinkukPreview?: string
  url: string
  image?: string
  venueName?: string
  address?: string
  city?: string
  postalCode?: string
  region?: string
  country?: string
  lat?: number
  lng?: number
  timezone?: string
  ticketUrl?: string
  price?: string
  categories?: string[]
  origin: string
  /** Platform venue id, when the event links a venue record. */
  venueRef?: string
}

export interface AgendaVenue {
  id: string
  name: string
  description?: string
  address?: string
  city?: string
  postalCode?: string
  region?: string
  country?: string
  phone?: string
  website?: string
  url?: string
  lat?: number
  lng?: number
}

/** See source-eventfrog for why `location` is widened separately. */
export type StagedItem = Omit<NormalizedItem, 'location'> &
  Record<string, unknown> & {
    location?: NonNullable<NormalizedItem['location']> & Record<string, unknown>
  }

// ------------------------------------------------------------ helpers

const COUNTRY_TEXT: Record<string, string> = {
  suisse: 'CH', schweiz: 'CH', switzerland: 'CH', svizzera: 'CH', svizra: 'CH',
  france: 'FR', frankreich: 'FR',
  deutschland: 'DE', germany: 'DE', allemagne: 'DE', germania: 'DE',
  'österreich': 'AT', oesterreich: 'AT', austria: 'AT', autriche: 'AT',
  italia: 'IT', italy: 'IT', italie: 'IT', italien: 'IT',
  belgique: 'BE', belgium: 'BE', 'belgië': 'BE', belgie: 'BE', belgien: 'BE',
  nederland: 'NL', netherlands: 'NL', 'the netherlands': 'NL', 'pays-bas': 'NL', niederlande: 'NL',
  'united states': 'US', 'united states of america': 'US', usa: 'US',
  'españa': 'ES', espana: 'ES', spain: 'ES', espagne: 'ES', spanien: 'ES',
  portugal: 'PT',
  'united kingdom': 'GB', uk: 'GB', 'great britain': 'GB', england: 'GB',
  luxembourg: 'LU', luxemburg: 'LU',
  polska: 'PL', poland: 'PL', pologne: 'PL', polen: 'PL',
  canada: 'CA', 'czech republic': 'CZ', czechia: 'CZ', denmark: 'DK', danmark: 'DK',
  sweden: 'SE', sverige: 'SE', norway: 'NO', norge: 'NO', ireland: 'IE',
}

/** ISO-2 when recognisable; otherwise null (never a guess). */
export function countryCode(raw: string | null | undefined): string | null {
  if (!raw) return null
  const s = raw.trim()
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase()
  return COUNTRY_TEXT[s.toLowerCase()] ?? null
}

export function slugKey(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

function clean(s: unknown): string | undefined {
  if (typeof s !== 'string') return undefined
  const t = s.replace(/\s+/g, ' ').trim()
  return t || undefined
}

/** clean() for platform text that may carry HTML entities (TEC venue names: "/&nbsp;"). */
function cleanText(s: unknown): string | undefined {
  return typeof s === 'string' ? clean(htmlToText(s)) : undefined
}

function httpUrl(u: unknown, base?: string): string | undefined {
  if (typeof u !== 'string' || !u.trim()) return undefined
  try {
    const url = base ? new URL(u.trim(), base) : new URL(u.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}

/** "2026-12-20 15:00:00" in `tz` -> ISO with offset. Null when unparseable. */
export function localToIso(local: string, tz: string | undefined): string | null {
  const s = local.trim().replace(' ', 'T')
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  if (!tz || !isValidTimeZone(tz)) return null
  return zonedWallTimeToUtc(s, tz)
}

// ------------------------------------------------------------ tribe

interface TribeVenue {
  id?: number; venue?: string; address?: string; city?: string; zip?: string
  province?: string; state?: string; country?: string; phone?: string; website?: string; url?: string
  geo_lat?: number | string; geo_lng?: number | string
}
interface TribeEvent {
  id: number; title?: string; description?: string; excerpt?: string; url?: string; website?: string
  start_date?: string; end_date?: string; utc_start_date?: string; utc_end_date?: string
  all_day?: boolean; timezone?: string; cost?: string; image?: { url?: string } | false
  venue?: TribeVenue | TribeVenue[] | []; categories?: { name?: string; slug?: string }[]
  status?: string; hide_from_listings?: boolean
}

function num(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) && n !== 0 ? n : undefined
}

function utcToIso(v: string | undefined): string | undefined {
  if (!v) return undefined
  const s = v.trim().replace(' ', 'T')
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s) ? `${s}Z` : undefined
}

export function parseTribePage(json: unknown, feed: AgendaFeed): { events: AgendaEvent[]; venues: AgendaVenue[] } {
  const events: AgendaEvent[] = []
  const venues: AgendaVenue[] = []
  const list = (json as { events?: TribeEvent[] })?.events ?? []
  for (const e of list) {
    if (!e?.id || e.hide_from_listings || (e.status && e.status !== 'publish')) continue
    const title = clean(htmlToText(e.title))
    if (!title) continue
    const v = Array.isArray(e.venue) ? e.venue[0] : e.venue
    const start = e.all_day ? e.start_date?.slice(0, 10) : utcToIso(e.utc_start_date)
    if (!start) continue
    let end = e.all_day ? e.end_date?.slice(0, 10) : utcToIso(e.utc_end_date)
    // TEC stores "no end" as end == start; an equal end says nothing.
    if (end === start) end = undefined
    const venueName = cleanText(v?.venue)
    if (v?.id && venueName) {
      venues.push({
        id: `tribe-venue-${v.id}`,
        name: venueName,
        address: cleanText(v.address),
        city: cleanText(v.city),
        postalCode: clean(v.zip),
        region: clean(v.province ?? v.state),
        country: countryCode(v.country) ?? undefined,
        phone: clean(v.phone),
        website: httpUrl(v.website),
        url: httpUrl(v.url),
        lat: num(v.geo_lat),
        lng: num(v.geo_lng),
      })
    }
    const lat = num(v?.geo_lat)
    const lng = num(v?.geo_lng)
    events.push({
      id: `tribe-${e.id}`,
      title,
      start,
      end,
      description: htmlToText(e.description) ?? htmlToText(e.excerpt),
      url: httpUrl(e.url) ?? feed.url,
      image: e.image && typeof e.image === 'object' ? httpUrl(e.image.url) : undefined,
      venueName,
      address: cleanText(v?.address),
      city: cleanText(v?.city),
      postalCode: clean(v?.zip),
      region: clean(v?.province ?? v?.state),
      country: countryCode(v?.country) ?? undefined,
      lat: lat != null && lng != null ? lat : undefined,
      lng: lat != null && lng != null ? lng : undefined,
      timezone: e.timezone && isValidTimeZone(e.timezone) ? e.timezone : feed.config.timezone,
      ticketUrl: httpUrl(e.website),
      price: clean(e.cost),
      categories: (e.categories ?? []).map((c) => clean(c.name)).filter((x): x is string => !!x),
      origin: 'tribe',
      venueRef: v?.id ? `tribe-venue-${v.id}` : undefined,
    })
  }
  return { events, venues }
}

// ------------------------------------------------------------ squarespace

interface SqsItem {
  id?: string; title?: string; startDate?: number; endDate?: number; fullUrl?: string
  assetUrl?: string; excerpt?: string; body?: string; tags?: string[]; categories?: string[]
  location?: {
    addressTitle?: string; addressLine1?: string; addressLine2?: string; addressCountry?: string
    markerLat?: number; markerLng?: number; mapLat?: number; mapLng?: number
  }
}

/** "Hillsboro, Oregon, 97124" -> city / region / postal. */
export function splitAddressLine2(line: string | undefined): { city?: string; region?: string; postal?: string } {
  const segs = (line ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  if (!segs.length) return {}
  const out: { city?: string; region?: string; postal?: string } = { city: segs[0] }
  if (segs[1]) {
    const m = /^(.*?)(?:\s+(\d{4,5}(?:-\d{4})?))?$/.exec(segs[1])
    out.region = clean(m?.[1])
    if (m?.[2]) out.postal = m[2]
  }
  if (segs[2] && /^\d{4,5}(-\d{4})?$/.test(segs[2])) out.postal = segs[2]
  return out
}

export function parseSquarespace(json: unknown, feed: AgendaFeed, nowMs = Date.now()): AgendaEvent[] {
  const d = json as { upcoming?: SqsItem[]; past?: SqsItem[]; items?: SqsItem[] }
  const list = [...(d?.upcoming ?? d?.items ?? []), ...(feed.config.include_past ? d?.past ?? [] : [])]
  const base = new URL(feed.url).origin
  const out: AgendaEvent[] = []
  for (const it of list) {
    if (!it?.id || !it.title || typeof it.startDate !== 'number') continue
    if (!feed.config.include_past && (it.endDate ?? it.startDate) < nowMs - 86_400_000) continue
    const loc = it.location ?? {}
    const lat = loc.markerLat ?? loc.mapLat
    const lng = loc.markerLng ?? loc.mapLng
    // Squarespace fills a venue that was never placed on the map with its own
    // default pin (New York, 40.7207559 / -74.0007613): not a location.
    const sqsDefault = typeof lat === 'number' && typeof lng === 'number' &&
      Math.abs(lat - 40.7207559) < 1e-4 && Math.abs(lng + 74.0007613) < 1e-4
    const hasGeo = typeof lat === 'number' && typeof lng === 'number' && !(lat === 0 && lng === 0) && !sqsDefault
    // Squarespace stores stray milliseconds (23:55:00.228); a minute is the
    // precision anyone published, and identical instants are what dedup keys on.
    const minute = (ms: number) => new Date(Math.round(ms / 60_000) * 60_000).toISOString()
    const { city, region, postal } = splitAddressLine2(loc.addressLine2)
    out.push({
      id: `sqs-${it.id}`,
      title: cleanText(it.title) ?? clean(it.title)!,
      start: minute(it.startDate),
      end: typeof it.endDate === 'number' && it.endDate > it.startDate ? minute(it.endDate) : undefined,
      description: htmlToText(it.excerpt) ?? htmlToText(it.body)?.slice(0, 4000),
      url: httpUrl(it.fullUrl, base) ?? feed.url,
      image: httpUrl(it.assetUrl),
      venueName: cleanText(loc.addressTitle),
      address: cleanText(loc.addressLine1),
      city: city ?? feed.config.default_city,
      region,
      postalCode: postal,
      country: countryCode(loc.addressCountry) ?? feed.config.default_country,
      lat: hasGeo ? lat : undefined,
      lng: hasGeo ? lng : undefined,
      timezone: feed.config.timezone,
      categories: [...(it.categories ?? []), ...(it.tags ?? [])],
      origin: 'squarespace',
    })
  }
  return out
}

// ------------------------------------------------------------ visitBerlin

/** Card categories that are not events of the listing: paid ads, and exhibitions,
 * which the listing shows under today's date every day. */
const VISITBERLIN_SKIP = /^(Anzeige|Ausstellungen)$/

/**
 * One page of visitBerlin's Drupal event listing (`/de/events-lgbti-berlin`).
 * Each `teaser-tile--event` card carries its category tag, title, teaser, the
 * next occurrence as an ISO `datetime` with offset, and the venue name. The
 * detail pages' JSON-LD collapses a recurring event into one first-to-last
 * span, so the card's own next date is the one taken.
 */
export function parseVisitBerlin(html: string, feed: AgendaFeed): AgendaEvent[] {
  const base = new URL(feed.url).origin
  const out: AgendaEvent[] = []
  for (const m of html.matchAll(/<article[^>]*teaser-tile--event[^>]*>([\s\S]*?)<\/article>/g)) {
    const a = m[1]
    const tag = cleanText(/teaser-tile__tag[^>]*>([\s\S]*?)<\/div>/.exec(a)?.[1])
    if (tag && VISITBERLIN_SKIP.test(tag)) continue
    const title = cleanText(/heading-highlight__inner">([\s\S]*?)<\/span>/.exec(a)?.[1])
    const span = /teaser-tile__timespan">([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>/.exec(a)?.[1] ?? ''
    const times = [...span.matchAll(/datetime="([^"]+)"/g)].map((t) => t[1])
    const start = times[0] ?? /teaser-tile__duration">\s*<time[^>]*datetime="([^"]+)"/.exec(a)?.[1]
    const href = /teaser-tile__link"[^>]*href="([^"]+)"/.exec(a)?.[1]
    if (!title || !start || !href || Number.isNaN(Date.parse(start))) continue
    const end = times[1] && Date.parse(times[1]) > Date.parse(start) ? times[1] : undefined
    out.push({
      id: `visitberlin-${href.replace(/^.*\/event\//, '')}-${start.slice(0, 10)}`,
      title,
      start: new Date(start).toISOString(),
      end: end ? new Date(end).toISOString() : undefined,
      description: cleanText(/teaser-tile__description">([\s\S]*?)<\/div>/.exec(a)?.[1]),
      url: httpUrl(href, base) ?? feed.url,
      venueName: cleanText(/teaser-tile__location">\s*<span class="address">([\s\S]*?)<\/span>/.exec(a)?.[1]),
      city: feed.config.default_city,
      country: feed.config.default_country,
      timezone: feed.config.timezone,
      categories: tag ? [tag] : [],
      origin: 'visitberlin',
    })
  }
  return out
}

// ------------------------------------------------------------ queer filter

/**
 * Words that make an event queer by its own description. Deliberately
 * narrow: whole words only ("trans" is not "transport"), and no generic
 * words like rainbow/Regenbogen (children's events) or vogue.
 */
export const QUEER_TERMS =
  /\b(lgbt\w*|lgbtq\w*|lgbtiq\w*|lgbtqia\w*|2slgbtq\w*|queer\w*|gay|gays|lesb\w*|bisex\w*|trans\*?|transgender\w*|trans\s?(?:people|personen|menschen|women|men|frauen|männer)|non-?binary|nonbinär\w*|nicht-?binär\w*|intersex\w*|inter\*|two-?spirit\w*|butch|transidentit\w*|coming[- ]out|ballroom|drag|pride|csd|christopher street day|tunten\w*|schwul\w*|homosex\w*|fierté|orgullo|sapph\w*|bi\+)(?!\w)/i

export function isQueerEvent(e: Pick<AgendaEvent, 'title' | 'description'>): boolean {
  return QUEER_TERMS.test(`${e.title} \n ${e.description ?? ''}`)
}

// ------------------------------------------------------------ guidle

interface GuidleOffer { id?: number; title?: string; url?: string; category?: string }

/**
 * guidle publishes a multi-day event as one whole-day occurrence per day.
 * When every occurrence spans exactly one day and each starts where the
 * previous ended, they are one event: return it once, first start to last
 * end. Anything else (a weekly evening, a gap) is left as separate dates.
 */
export function collapseDailyRun(events: AgendaEvent[]): AgendaEvent[] {
  if (events.length < 2) return events
  const DAY = 86_400_000
  const sorted = [...events].sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
  for (let k = 0; k < sorted.length; k++) {
    const e = sorted[k]
    if (!e.end || Date.parse(e.end) - Date.parse(e.start) !== DAY) return events
    if (k && Date.parse(e.start) !== Date.parse(sorted[k - 1].end!)) return events
  }
  return [{ ...sorted[0], end: sorted[sorted.length - 1].end }]
}

/**
 * One page of guidle's portal search API (`/api/rest/2.0/portals/search-offers`).
 * Only offers in the "Veranstaltungen" group are events; the same filter also
 * returns associations ("Vereine"), which have no date.
 */
export function guidleOfferUrls(json: unknown): { urls: string[]; more: boolean } {
  const d = (json ?? {}) as { groups?: { offers?: GuidleOffer[] }[]; moreExists?: boolean }
  const urls: string[] = []
  for (const g of d.groups ?? []) {
    for (const o of g.offers ?? []) {
      if (o?.category !== 'Veranstaltungen') continue
      const u = httpUrl(o.url)
      if (u && u.startsWith('https://www.guidle.com/')) urls.push(u)
    }
  }
  return { urls, more: d.moreExists === true }
}

// ------------------------------------------------------------ opendatasoft

interface OdsRecord {
  id?: string; url?: string; title?: string; lead_text?: string; description?: string
  date_start?: string; date_end?: string; occurrences?: string
  address_name?: string; address_street?: string; address_zipcode?: string; address_city?: string
  lat_lon?: { lat?: number; lon?: number } | null; cover_url?: string; access_link?: string
  qfap_tags?: string; price_detail?: string
}

/**
 * Records from an Opendatasoft dataset shaped like Paris's "Que faire à Paris"
 * (`/api/explore/v2.1/catalog/datasets/<id>/records`). One event per listed
 * occurrence (`start_end;start_end`). The offsets in that field are not
 * trustworthy (+02:00 on January dates), so the wall time is kept and the
 * feed's timezone applied.
 */
export function parseOdsRecords(json: unknown, feed: AgendaFeed, nowMs = Date.now()): AgendaEvent[] {
  const list = ((json ?? {}) as { results?: OdsRecord[] }).results ?? []
  const tz = feed.config.timezone
  const wall = (s: string) => localToIso(s.slice(0, 19).replace('T', ' '), tz)
  const out: AgendaEvent[] = []
  for (const r of list) {
    const title = clean(r.title)
    if (!r.id || !title) continue
    const occ = (r.occurrences ?? '').split(';').map((x) => x.split('_')).filter((x) => x.length === 2 && x[0])
    const spans = occ.length ? occ.slice(0, 60) : (r.date_start ? [[r.date_start, r.date_end ?? '']] : [])
    const lat = r.lat_lon?.lat, lng = r.lat_lon?.lon
    for (const [a, b] of spans) {
      const start = wall(a)
      if (!start) continue
      const end = b ? wall(b) ?? undefined : undefined
      if (Date.parse(end ?? start) < nowMs - 86_400_000) continue
      out.push({
        id: spans.length > 1 ? `ods-${r.id}#${a.slice(0, 16)}` : `ods-${r.id}`,
        title,
        start,
        end,
        description: htmlToText(r.description)?.slice(0, 4000) ?? clean(r.lead_text),
        url: httpUrl(r.url) ?? feed.url,
        image: httpUrl(r.cover_url),
        venueName: clean(r.address_name),
        address: clean(r.address_street),
        postalCode: clean(r.address_zipcode),
        city: clean(r.address_city) ?? feed.config.default_city,
        country: feed.config.default_country,
        lat: typeof lat === 'number' ? lat : undefined,
        lng: typeof lng === 'number' ? lng : undefined,
        timezone: tz,
        ticketUrl: httpUrl(r.access_link),
        categories: (r.qfap_tags ?? '').split(';').map((t) => t.trim()).filter(Boolean),
        origin: 'opendatasoft',
      })
    }
  }
  return out
}

// ------------------------------------------------------------ sociablekit

/**
 * A SociableKit "Facebook page events" widget (a Wix or WordPress site embeds
 * it; the events never appear in the host page's HTML). Its data is a public
 * JSON at data.accentapi.com/feed/<widget id>.json with one row per Facebook
 * event occurrence: UTC start/end, coordinates and a Facebook-formatted
 * location line `Venue, Street, City, ST 12345, Country`.
 */
export interface SkEvent {
  event_id?: string
  event_time_id?: string
  name?: string
  event_start_utc?: string
  event_end_utc?: string
  description?: string
  html_link?: string
  image?: string
  ticket_uri?: string
  event_venue?: string
  location?: string
  event_lati?: string | number
  event_longi?: string | number
  is_online?: string | boolean
}

/** `Venue, Street, City, ST 12345, Country` (venue optional) -> parts. */
export function splitFacebookLocation(raw: string | undefined, venue: string | undefined): {
  venueName?: string; address?: string; city?: string; region?: string; postalCode?: string; country?: string
} {
  const seg = (raw ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  if (!seg.length) return {}
  const out: ReturnType<typeof splitFacebookLocation> = {}
  const cc = countryCode(seg[seg.length - 1])
  if (cc) { out.country = cc; seg.pop() }
  const tail = seg[seg.length - 1]
  const m = tail ? /^([A-Z]{2})(?:\s+(\d{5})(?:-\d{4})?)?$/.exec(tail) : null
  if (m) { out.region = m[1]; if (m[2]) out.postalCode = m[2]; seg.pop() }
  if (seg.length) out.city = seg.pop()
  const v = clean(venue)
  // A venue that is just the street line is no venue name.
  if (v && !/^\d/.test(v) && seg[0] === v) { out.venueName = v; seg.shift() }
  if (seg.length) out.address = seg.join(', ')
  return out
}

export function parseSociableKit(json: unknown, feed: AgendaFeed, nowMs = Date.now()): AgendaEvent[] {
  const list = ((json as { events?: SkEvent[] })?.events ?? []) as SkEvent[]
  const out: AgendaEvent[] = []
  for (const e of list) {
    const key = clean(e.event_time_id) ?? clean(e.event_id)
    const title = clean(e.name)
    const start = e.event_start_utc ? Date.parse(e.event_start_utc) : NaN
    if (!key || !title || Number.isNaN(start)) continue
    const endMs = e.event_end_utc ? Date.parse(e.event_end_utc) : NaN
    if ((Number.isNaN(endMs) ? start : endMs) < nowMs - 86_400_000) continue
    const online = e.is_online === true || e.is_online === 'true' || e.is_online === '1'
    const lat = Number(e.event_lati)
    const lng = Number(e.event_longi)
    const hasGeo = !online && Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0) &&
      e.event_lati !== '' && e.event_longi !== ''
    const loc = online ? {} : splitFacebookLocation(e.location, e.event_venue)
    out.push({
      id: `fb-${key}`,
      title,
      start: new Date(start).toISOString(),
      end: !Number.isNaN(endMs) && endMs > start ? new Date(endMs).toISOString() : undefined,
      description: htmlToText(e.description)?.slice(0, 4000),
      url: httpUrl(e.html_link) ?? feed.url,
      image: httpUrl(e.image),
      ticketUrl: httpUrl(e.ticket_uri),
      venueName: loc.venueName,
      address: loc.address,
      city: loc.city ?? feed.config.default_city,
      region: loc.region,
      postalCode: loc.postalCode,
      country: loc.country ?? feed.config.default_country,
      lat: hasGeo ? lat : undefined,
      lng: hasGeo ? lng : undefined,
      timezone: feed.config.timezone,
      origin: 'sociablekit',
    })
  }
  return out
}

// ------------------------------------------------------------ ics

export function icsToAgenda(e: IcsEvent, feed: AgendaFeed): AgendaEvent {
  const loc = parseLocation(e.location)
  const link = e.url ?? undefined
  // "Until midnight" is sometimes written as 00:00 on the START date (HOSI
  // Wien: 21:00 -> 00:00); a day later is what it means. Past that, drop it.
  let end = e.end?.iso
  if (end && Date.parse(end) <= Date.parse(e.start.iso)) {
    const next = new Date(Date.parse(end) + 86_400_000).toISOString()
    end = Date.parse(next) > Date.parse(e.start.iso) ? next : undefined
  }
  return {
    id: `ics-${e.instanceKey}`,
    title: e.summary.trim(),
    start: e.start.iso,
    end,
    description: htmlToText(e.description),
    url: httpUrl(link) ?? feed.url,
    venueName: loc.venueName ?? (e.location ? undefined : feed.config.default_venue),
    address: loc.address ?? (e.location ? undefined : feed.config.default_address),
    city: loc.city ?? feed.config.default_city,
    postalCode: loc.postalCode ?? (e.location ? undefined : feed.config.default_postal_code),
    country: loc.countryCode ?? feed.config.default_country,
    timezone: e.start.tzid ?? feed.config.timezone,
    origin: `ics:${e.origin}`,
  }
}

// ------------------------------------------------------------ json-ld

/** A JSON-LD time with no offset ("2027-01-08T19:00") is wall time in the feed's zone. */
const NAIVE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/

export function jsonLdToAgenda(e: JsonLdEvent, feed: AgendaFeed): AgendaEvent {
  const tz = feed.config.timezone
  let end = e.end ?? undefined
  // guidle writes the closing time of a night that runs past midnight on the
  // start date ("19:00" to "05:00" the same day): it ends the next day.
  if (end && NAIVE_TIME.test(end) && NAIVE_TIME.test(e.start) && end <= e.start) {
    const d = new Date(`${end.slice(0, 10)}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + 1)
    end = d.toISOString().slice(0, 10) + end.slice(10)
  }
  // A worldwide list with no offsets (PinkUk): one feed zone cannot be right
  // for all of it, so date_only keeps the date and drops the clock.
  const wall = (v: string) => feed.config.date_only ? v.slice(0, 10) : (NAIVE_TIME.test(v) ? localToIso(v, tz) ?? v : v)
  // PinkUk publishes "/events//events/<path>": an empty segment followed by a
  // repeat of the one before it. Collapse it, or every link is a 404.
  const url = e.url.replace(/\/([^/]+)\/\/\1\//, '/$1/')
  const pinkuk = sourceNameFor(feed) === PINKUK_SOURCE && pinkukEventUrl(url) !== null
  const preview = pinkuk && isPinkukPreview(e.description) ? e.description ?? undefined : undefined
  return {
    id: `url-${url}`,
    title: e.title,
    start: wall(e.start),
    end: end ? wall(end) : undefined,
    description: preview ? undefined : e.description ?? undefined,
    ...(preview ? { pinkukPreview: preview } : {}),
    url,
    image: e.image ?? undefined,
    venueName: e.venueName && e.venueName !== e.city ? e.venueName : undefined,
    address: e.street ?? undefined,
    city: e.city ?? feed.config.default_city,
    region: e.region ?? undefined,
    postalCode: e.postal ?? undefined,
    country: countryCode(e.country) ?? feed.config.default_country,
    lat: e.lat ?? undefined,
    lng: e.lng ?? undefined,
    timezone: feed.config.timezone,
    origin: 'jsonld',
  }
}

/** Detail-page URLs from a JSON-LD ItemList on a listing page. */
export function itemListUrls(html: string, pageUrl: string): string[] {
  const out = new Set<string>()
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let json: unknown
    try { json = JSON.parse(m[1].trim()) } catch { continue }
    const stack: unknown[] = [json]
    while (stack.length) {
      const x = stack.pop()
      if (Array.isArray(x)) { stack.push(...x); continue }
      if (!x || typeof x !== 'object') continue
      const o = x as Record<string, unknown>
      if (o['@type'] === 'ItemList' && Array.isArray(o.itemListElement)) {
        for (const li of o.itemListElement as Record<string, unknown>[]) {
          const u = httpUrl(li?.url ?? (li?.item as Record<string, unknown> | undefined)?.url ?? li?.item, pageUrl)
          if (u) out.add(u)
        }
      }
      for (const v of Object.values(o)) if (v && typeof v === 'object') stack.push(v)
    }
  }
  return [...out]
}

/**
 * Same-site detail links on a listing page whose path matches `pattern`,
 * absolute, without fragment, in page order. Query strings are kept: some
 * sites key the detail page on them.
 */
export function listingLinks(html: string, pageUrl: string, pattern: string): string[] {
  const re = new RegExp(pattern)
  const base = new URL(pageUrl)
  const out = new Set<string>()
  for (const m of html.matchAll(/href\s*=\s*["']([^"'#]+)/gi)) {
    let u: URL
    try { u = new URL(decodeEntities(m[1]), base) } catch { continue }
    if (u.hostname.replace(/^www\./, '') !== base.hostname.replace(/^www\./, '')) continue
    if (!re.test(u.pathname)) continue
    out.add(u.href)
  }
  return [...out]
}

/**
 * Split values into chunks of at most `maxCount` items whose URL-encoded
 * lengths (plus a separator each) stay within `maxChars`, for PostgREST
 * `in.(...)` filters. A single value longer than the budget gets its own chunk.
 */
export function chunkByEncodedLength(values: string[], maxCount: number, maxChars: number): string[][] {
  const out: string[][] = []
  let cur: string[] = []
  let len = 0
  for (const v of values) {
    const n = encodeURIComponent(v).length + 3
    if (cur.length && (cur.length >= maxCount || len + n > maxChars)) { out.push(cur); cur = []; len = 0 }
    cur.push(v)
    len += n
  }
  if (cur.length) out.push(cur)
  return out
}

/** Listing page n (1-based) of a paginated listing; page 1 is the feed URL itself. */
/** Listing page n (1-based) under a `param` pager whose first page is numbered `base` (Drupal: 0). */
export function listingPageUrl(feedUrl: string, param: string, n: number, base = 1): string {
  const u = new URL(feedUrl)
  if (n > 1) u.searchParams.set(param, String(n - 1 + base))
  return u.href
}

export function placeToAgendaVenue(p: JsonLdPlace, feed: AgendaFeed): AgendaVenue {
  return {
    id: `url-${p.url}`,
    name: p.name,
    description: p.description ?? undefined,
    address: p.street ?? undefined,
    city: p.city ?? feed.config.default_city,
    postalCode: p.postal ?? undefined,
    region: p.region ?? undefined,
    country: countryCode(p.country) ?? feed.config.default_country,
    phone: p.phone ?? undefined,
    website: p.website ?? undefined,
    url: p.url,
    lat: p.lat ?? undefined,
    lng: p.lng ?? undefined,
  }
}

// ------------------------------------------------------------ llm_page

export const LLM_SYSTEM = `You extract LGBTQ+ community events from the text of an event calendar web page.
Return ONLY JSON: {"events":[{"title":string,"start":string,"end":string|null,"venue_name":string|null,"address":string|null,"city":string|null,"country_code":string|null,"description":string|null,"url":string|null,"image":string|null,"date_text":string|null,"date_status":"confirmed"|"expected"}]}
Rules:
- One entry per event occurrence that is listed on the page. Never invent events, dates, places or links.
- "start"/"end": local time exactly as printed, formatted "YYYY-MM-DDTHH:MM", or "YYYY-MM-DD" when no time is given. If the page omits the year, infer it from context (upcoming dates); if impossible, skip the event.
- "date_text": the date copied word for word from the page.
- "date_status": "expected" when the page calls the date expected, provisional, estimated or to be confirmed, or prints only a month (then use the first day of that month as "start"); else "confirmed".
- "country_code": ISO 3166-1 alpha-2 only when the page states or clearly implies the country; else null.
- "url": the event's own link if the text shows one, else null. "description": one or two sentences from the page, else null.
- Skip navigation, ads, newsletters, opening-hours-only text and past events.
If there are no events, return {"events":[]}.`

export interface LlmEventRow {
  title?: unknown; start?: unknown; end?: unknown; venue_name?: unknown; address?: unknown
  city?: unknown; country_code?: unknown; description?: unknown; url?: unknown; image?: unknown
  date_text?: unknown; date_status?: unknown
}

/** Split page text into chunks on paragraph boundaries. */
export function chunkText(text: string, size = 12_000, max = 6): string[] {
  const out: string[] = []
  let cur = ''
  for (const para of text.split(/\n{2,}/)) {
    if ((cur + '\n\n' + para).length > size && cur) {
      out.push(cur)
      if (out.length >= max) return out
      cur = ''
    }
    cur = cur ? `${cur}\n\n${para}` : para.slice(0, size)
  }
  if (cur && out.length < max) out.push(cur)
  return out
}

const LOCAL_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?$/

/**
 * LLM rows -> AgendaEvent. Anything the model returns that does not satisfy
 * the contract (no title, no parseable date, a past date) is dropped and
 * counted, never repaired by guessing.
 */
export function llmRowsToAgenda(
  rows: LlmEventRow[],
  feed: AgendaFeed,
  nowMs = Date.now(),
  pageText = '',
): { events: AgendaEvent[]; dropped: number } {
  // This source has exact per-occurrence machine data. A failed detail fetch
  // must never silently fall back to model-generated dates.
  if (feed.slug === 'visit-brussels-lgbtqia') return { events: [], dropped: rows.length }
  const out: AgendaEvent[] = []
  let dropped = 0
  const tz = feed.config.timezone
  const flat = (v: string) => v.replace(/\s+/g, ' ').trim().toLowerCase()
  const page = flat(pageText)
  for (const r of rows) {
    const title = clean(r.title)
    const startRaw = clean(r.start)
    if (!title || title.length < 3 || !startRaw || !LOCAL_RE.test(startRaw)) { dropped++; continue }
    const dateOnly = feed.config.date_only || startRaw.length === 10
    const start = dateOnly ? startRaw.slice(0, 10) : localToIso(startRaw, tz)
    if (!start || Number.isNaN(Date.parse(start))) { dropped++; continue }
    const endRaw = clean(r.end)
    let end: string | undefined
    if (endRaw && LOCAL_RE.test(endRaw)) {
      end = (dateOnly ? endRaw.slice(0, 10) : localToIso(endRaw, tz)) ?? undefined
      if (end && Date.parse(end) < Date.parse(start)) end = undefined
    }
    if (!feed.config.include_past && Date.parse(end ?? start) < nowMs - 86_400_000) { dropped++; continue }
    const city = clean(r.city) ?? feed.config.default_city
    // Kept as evidence only when the page really prints it.
    const dateText = clean(r.date_text)?.slice(0, 200)
    out.push({
      dateStatus: feed.config.dates_projected || r.date_status === 'expected' ? 'projected' : undefined,
      dateEvidence: dateText && page.includes(flat(dateText)) ? dateText : undefined,
      // Identity = title + LOCAL date: stable across runs for the same listing.
      id: `llm-${slugKey(title)}-${startRaw.slice(0, 10)}`,
      title,
      start,
      end,
      description: clean(r.description),
      url: httpUrl(r.url, feed.url) ?? feed.url,
      image: httpUrl(r.image, feed.url),
      venueName: clean(r.venue_name),
      address: clean(r.address),
      city,
      country: countryCode(clean(r.country_code)) ?? feed.config.default_country,
      timezone: dateOnly ? undefined : tz,
      origin: 'llm_page',
    })
  }
  return { events: out, dropped }
}

// ------------------------------------------------------------ normalize

export function sourceNameFor(feed: Pick<AgendaFeed, 'slug'>): string {
  return `agenda-${feed.slug}`
}

export function normalizeAgendaEvent(e: AgendaEvent, feed: AgendaFeed): StagedItem {
  const eventType = pickEventType(`${e.title} ${(e.categories ?? []).join(' ')}`)
  const urls = [...new Set([e.url, feed.url].filter(Boolean))]
  const tags = ['lgbtq', ...(feed.config.tags ?? [])]
  if (eventType === 'fetish') tags.push('fetish')
  return {
    entityType: 'event',
    sourceId: e.id,
    sourceName: sourceNameFor(feed),
    name: e.title,
    title: e.title,
    // Explicit blank prevents the commit's enriched-description fallback from
    // promoting a clipped directory teaser. The source receipt is kept below.
    description: e.pinkukPreview ? '' : e.description,
    event_type: eventType,
    start_date: e.start,
    end_date: e.end,
    dates: { start: e.start, end: e.end },
    venue_name: e.venueName,
    // The directory URL stays in urls and metadata as evidence, not as the organiser website.
    website: sourceNameFor(feed) === PINKUK_SOURCE ? '' : e.sourceWebsite ?? e.url,
    // Explicit unknown suppresses legacy commit fallback from urls[0].
    // PinkUK directory/organizer info links are not booking links.
    ticket_url: sourceNameFor(feed) === PINKUK_SOURCE ? '' : e.ticketUrl,
    price: e.price,
    location: {
      lat: e.lat,
      lng: e.lng,
      address: e.address,
      city: e.city,
      postal_code: e.postalCode,
      state: e.region,
      country: e.country,
      timezone: e.timezone,
    },
    images: e.image ? [e.image] : [],
    tags: [...new Set(tags)],
    urls,
    metadata: {
      source: sourceNameFor(feed),
      feed: feed.slug,
      feed_url: feed.url,
      adapter: feed.adapter,
      origin: e.origin,
      url: e.url,
      categories: e.categories ?? [],
      ...(e.pinkukPreview ? { pinkuk_preview: e.pinkukPreview } : {}),
      ...(e.dateStatus ? { date_status: e.dateStatus } : {}),
      ...(e.dateEvidence ? { date_evidence: { quote: e.dateEvidence, url: e.dateEvidenceUrl ?? feed.url } } : {}),
      ...(e.sourceOccurrence ? { source_occurrence: e.sourceOccurrence } : {}),
      ...(e.venueRef ? { source_venue_id: e.venueRef } : {}),
    },
  }
}

export function normalizeAgendaVenue(v: AgendaVenue, feed: AgendaFeed): StagedItem {
  return {
    entityType: 'venue',
    sourceId: v.id,
    sourceName: sourceNameFor(feed),
    name: v.name,
    description: v.description,
    category: 'unknown',
    website: v.website,
    phone: v.phone,
    // validateVenueNormalized and pipeline-deduplicate read contacts{}, not the
    // top-level fields; without it every agenda venue carried W_NO_CONTACT.
    contacts: v.phone || v.website ? { phone: v.phone || undefined, website: v.website || undefined } : undefined,
    location: {
      lat: v.lat != null && v.lng != null ? v.lat : undefined,
      lng: v.lat != null && v.lng != null ? v.lng : undefined,
      address: v.address,
      city: v.city,
      postal_code: v.postalCode,
      state: v.region,
      country: v.country ?? feed.config.default_country,
    },
    tags: ['lgbtq'],
    urls: v.url ? [v.url] : [feed.url],
    metadata: { source: sourceNameFor(feed), feed: feed.slug, url: v.url ?? feed.url },
  }
}
