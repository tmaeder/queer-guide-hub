import { decodeEntities } from './html-entities.ts'
// ============================================================
// gaybasel.org — pure parsing for the sitemap-driven Basel queer agenda.
//
// In _shared so a one-shot importer can reuse it (berlin-events-parse precedent).
//
// ── SHAPE ────────────────────────────────────────────────────
// `sitemap.xml` is the index for the whole site: 1,113 URLs, of which
// 544 are `/locations/<id>/<slug>` and only 7 are `/events/<id>/<slug>`.
// So this is primarily a VENUE source that also carries a small live agenda.
//
// Event detail pages carry a clean schema.org Event with a proper offset
// ("2026-08-25T18:00:00+02:00") — no German date parsing is needed. Location
// pages carry no JSON-LD but do carry an address block and, on ~60% of them,
// coordinates next to a Google Maps embed.
//
// ── THE SOFT-404 ─────────────────────────────────────────────
// Every unknown path answers **HTTP 200** with an identical 32,776-byte shell —
// `/events/list`, `/api/events` and a nonexistent location id all do. `res.ok`
// is therefore worthless here, and the sitemap does contain ids that no longer
// resolve. A page is real only if it carries the detail-view marker; without
// that check this source reports success while writing nothing, which is the
// exact `scrape_sources` failure this codebase already has on record.
//
// ── THE TRI-BORDER TRAP ──────────────────────────────────────
// Basel sits on the CH/DE/FR corner and GayBasel lists the whole region:
// measured, 3 of 46 sampled locations are in Freiburg im Breisgau, GERMANY
// (47.99, 7.85). A "must be in Switzerland" coordinate gate looks like a safety
// check and is actually a data-loss bug — it would drop real venues. Coordinates
// are therefore validated against the tri-border box, and `country` is left NULL
// rather than guessed from a coordinate that sits kilometres from a border.
// A NULL country is filled later from the linked city; a wrong one is not
// recoverable, and drives safety-gating.
// ============================================================

export interface GbVenue {
  /** Numeric id from /locations/<id>/<slug> — the site's own stable key. */
  id: string
  slug: string
  url: string
  name: string
  street: string | null
  postal: string | null
  city: string | null
  lat: number | null
  lng: number | null
}

export interface GbEvent {
  /** Numeric id from /events/<id>/<slug>. */
  id: string
  slug: string
  url: string
  title: string
  /** ISO-8601; the source already supplies a correct offset. */
  start: string
  end: string | null
  description: string | null
  image: string | null
  venueName: string | null
  street: string | null
  postal: string | null
  city: string | null
  country: string | null
}

/** An agenda detail URL attests the event source; it does not establish
 * that a reader can buy a ticket for that occurrence. */
export function gaybaselEventSourceLinks(event: Pick<GbEvent, 'url'>) {
  return { website: event.url, urls: [event.url] }
}

/** Present on every real detail view and absent from the soft-404 shell. */
const DETAIL_MARKER = 'Zurück zur Übersicht'

/**
 * The only reliable liveness test on this host. Do NOT substitute a status-code
 * or byte-length check: the shell is served with 200, and its length changes
 * whenever the homepage teasers change.
 */
export const isRealDetailPage = (html: unknown): boolean =>
  String(html ?? '').includes(DETAIL_MARKER)

export const stripTags = (s: unknown): string =>
  String(s ?? '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[#0-9a-zA-Z]+;/g, (m) => decodeEntities(m))
    .replace(/\s+/g, ' ')
    .trim()

/**
 * The sitemap advertises `gaybasel.ch`, which 301s to `.org` on every request.
 * Rewriting once here saves a redirect per URL across 1,113 of them.
 */
export function urlsFromSitemap(xml: unknown): { events: string[]; locations: string[] } {
  const locs = [...String(xml ?? '').matchAll(/<loc>\s*(?:<!\[CDATA\[)?([^<\]]+?)(?:\]\]>)?\s*<\/loc>/g)]
    .map((m) => m[1].trim().replace('gaybasel.ch', 'gaybasel.org'))
  return {
    events: [...new Set(locs.filter((l) => /\/events\/\d+\//.test(l)))],
    locations: [...new Set(locs.filter((l) => /\/locations\/\d+\//.test(l)))],
  }
}

/**
 * One page of the agenda feed behind /events (`/events/all.json`): event detail
 * URLs plus the next page. The sitemap lists only the handful of events the
 * homepage features (9 of 28 upcoming, measured 2026-12-25), while this feed
 * pages through the whole agenda back to 2005. Banner tiles are skipped.
 */
export function urlsFromAgenda(json: unknown): { events: string[]; next: string | null } {
  const d = (json ?? {}) as { elements?: { type?: string; url?: string }[]; loadmore?: string }
  const events = (d.elements ?? [])
    .filter((e) => e?.type === 'event' && /^\/events\/\d+\//.test(String(e.url ?? '')))
    .map((e) => `https://www.gaybasel.org${e.url}`)
  const next = typeof d.loadmore === 'string' && d.loadmore.startsWith('/events/') ? `https://www.gaybasel.org${d.loadmore}` : null
  return { events, next }
}

export const idFromUrl = (url: unknown, kind: 'events' | 'locations'): string | null =>
  String(url ?? '').match(new RegExp(`/${kind}/(\\d+)/`))?.[1] ?? null

export const slugFromUrl = (url: unknown): string | null =>
  String(url ?? '').match(/\/(?:events|locations)\/\d+\/([^/?#]+)/)?.[1] ?? null

/**
 * `addressLocality` is sometimes "Basel" and sometimes "4058 Basel" — the postal
 * code prefixed into the city. A numeric-leading city would fail
 * `events_city_nonjunk_check` on the way in, so split rather than pass through.
 */
export function splitLocality(raw: unknown): { postal: string | null; city: string | null } {
  const s = stripTags(raw)
  if (!s) return { postal: null, city: null }
  const m = s.match(/^(\d{4,5})\s+(.+)$/)
  if (m) return { postal: m[1], city: m[2].trim() }
  return /^\d+$/.test(s) ? { postal: s, city: null } : { postal: null, city: s }
}

/**
 * The tri-border box: Basel plus the slice of Baden-Württemberg and Alsace this
 * agenda actually covers. Deliberately NOT a Switzerland-only test — see header.
 */
export function plausibleCoord(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  const la = Number(lat), ln = Number(lng)
  if (!Number.isFinite(la) || !Number.isFinite(ln) || la === 0 || ln === 0) return null
  return la > 45.5 && la < 48.6 && ln > 5.5 && ln < 10.8 ? { lat: la, lng: ln } : null
}

/** The one `application/ld+json` Event on an event detail page. */
function readEventJsonLd(html: unknown): Record<string, unknown> | null {
  for (const m of String(html ?? '').matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let blob: unknown
    try { blob = JSON.parse(m[1]) } catch { continue }
    for (const o of (Array.isArray(blob) ? blob : [blob])) {
      if (o && typeof o === 'object' && String((o as Record<string, unknown>)['@type'] ?? '').includes('Event')) {
        return o as Record<string, unknown>
      }
    }
  }
  return null
}

export function parseEvent(html: unknown, url: string): GbEvent | null {
  if (!isRealDetailPage(html)) return null
  const ev = readEventJsonLd(html)
  const id = idFromUrl(url, 'events')
  if (!ev || !id) return null

  const title = stripTags(ev.name)
  const start = String(ev.startDate ?? '').trim()
  // commit RAISEs on a missing title or start date; drop here instead.
  if (!title || !start) return null

  const place = (ev.location ?? {}) as Record<string, unknown>
  const addr = (place.address ?? {}) as Record<string, unknown>
  const { postal, city } = splitLocality(addr.addressLocality)
  const image = Array.isArray(ev.image) ? String(ev.image[0] ?? '') : String(ev.image ?? '')
  const cc = stripTags(addr.addressCountry).toUpperCase()

  return {
    id,
    slug: slugFromUrl(url) ?? id,
    url,
    title,
    start,
    end: String(ev.endDate ?? '').trim() || null,
    description: stripTags(ev.description) || null,
    image: image ? image.split('?')[0] : null,
    venueName: stripTags(place.name) || null,
    street: stripTags(addr.streetAddress) || null,
    postal,
    city,
    country: /^[A-Z]{2}$/.test(cc) ? cc : null,
  }
}

/**
 * Location pages have no JSON-LD. The address block follows an "Adresse"
 * heading; coordinates sit beside the Google Maps embed.
 */
export function parseLocation(html: unknown, url: string): GbVenue | null {
  const h = String(html ?? '')
  if (!isRealDetailPage(h)) return null
  const id = idFromUrl(url, 'locations')
  if (!id) return null

  const text = h.split(/<footer\b/i, 1)[0]
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
  const lines = text.split('\n').map((l) => stripTags(l)).filter(Boolean)

  const back = lines.indexOf(DETAIL_MARKER)
  const name = back >= 0 ? (lines[back + 1] ?? '') : (lines[0] ?? '')
  // "(tba)" is the site's placeholder for an unannounced venue, not a place.
  if (!name || /^\(tba\)$/i.test(name)) return null

  let street: string | null
  let cityRaw: string | null
  const address = h.match(/<div\b[^>]*\s+id\s*=\s*(["'])address\1[^>]*>([\s\S]*?)<\/div>/i)?.[2]
  if (address !== undefined) {
    // The three slots are name, street and locality. An empty street is an
    // empty slot, and the surrounding controls and footer are outside the div.
    const [, sourceStreet, sourceLocality] = address.split(/<br\b[^>]*>/i).map(stripTags)
    const contactLine = /^(?:anrufen|mail|e-mail|telefon)\s*:|^24-std\.-hotline\b|^für anmeldungen und kontakt\b|^genaue adresse siehe\b/i
    street = sourceStreet && !contactLine.test(sourceStreet) ? sourceStreet : null
    cityRaw = sourceLocality && !contactLine.test(sourceLocality) ? sourceLocality : null
    // Some location records put the full mailing address in the street slot.
    const fused = !cityRaw && street?.match(/^(.+),\s*(\d{4,5}\s+\p{L}.+)$/u)
    if (fused) {
      street = fused[1]
      cityRaw = fused[2]
    } else if (!cityRaw && sourceLocality && street && !/\d/.test(street)) {
      street = null
    }
  } else {
    const ai = lines.findIndex((l) => /^Adresse$/i.test(l))
    const block = ai >= 0 ? lines.slice(ai + 1, ai + 6) : []
    const labels = /^(Karte|Website|Webseite|Details|Telefon|Tel\.?|E-?Mail|Kontakt|Anfahrt|Öffnungszeiten|Facebook|Instagram)$/i
    const rest = block.filter((l) =>
      l !== name && !labels.test(l) && !/^\d{4}\s*-?$/.test(l))
    cityRaw = rest.find((l) => /^(\d{4,5}\s+)?[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ .'-]+$/.test(l) && !/strasse|str\.|gasse|weg|platz|allee|\d+\s*[A-Za-z]?$/i.test(l)) ?? null
    street = rest.find((l) => l !== cityRaw) ?? null
  }
  const { postal, city } = splitLocality(cityRaw)

  // The separator class excludes `-` so a NEGATIVE longitude is never read as
  // the gap between the pair. Trailing position makes it literal, no escape.
  const cm = h.match(/(4[0-9]\.\d{4,})[^0-9-]{1,30}([0-9]{1,2}\.\d{4,})/)
  const coord = cm ? plausibleCoord(cm[1], cm[2]) : null
  // These agenda labels describe a test, a variable location or an online
  // entry. A street or a map pin takes precedence over the label.
  if (!street && !coord && (
    /^(test|div\.|diverse|wechselnder austragungsort|zoom|online shop)$/i.test(name)
    || name === 'Basel' && city === 'Basel'
  )) {
    return null
  }

  return {
    id, slug: slugFromUrl(url) ?? id, url, name,
    street: street || null, postal, city,
    lat: coord?.lat ?? null, lng: coord?.lng ?? null,
  }
}
