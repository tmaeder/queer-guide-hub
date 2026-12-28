// Generic schema.org Event reader for arbitrary organiser pages.
//
// Used by source-observance-events, whose input is a hand-curated list of
// organiser URLs (Eventbrite, Squarespace, The Events Calendar, Humanitix,
// Meetup, city calendars). Those platforms differ in everything except one
// thing: they publish the event as application/ld+json for search engines. So
// this reads that block and nothing else — no CSS selectors, no prose parsing.
// A page without a parseable Event yields [] and is reported, never guessed.

import { decodeEntities } from './html-entities.ts'

export interface JsonLdEvent {
  title: string
  /** ISO 8601 as published (offset normalised to ±HH:MM). */
  start: string
  end: string | null
  description: string | null
  url: string
  image: string | null
  venueName: string | null
  street: string | null
  city: string | null
  region: string | null
  postal: string | null
  /** Upper-cased when it is a 2-letter code; free text ("Germany") otherwise. */
  country: string | null
  lat: number | null
  lng: number | null
  online: boolean
  status?: string | null
  /** Optional literal source receipt requested only by programme adapters with promoter scope. */
  publisherOrganizers?: Array<{ name: string; url: string }> | null
  sourcePage?: string
}

type Obj = Record<string, unknown>

const str = (v: unknown): string | null => {
  if (typeof v !== 'string') return null
  const s = decodeEntities(v).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  // Templates that print an empty field as the word (PinkUk's postalCode "null").
  return s && !/^(null|undefined)$/i.test(s) ? s : null
}
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}
const types = (o: Obj): string[] => {
  const t = o['@type']
  return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === 'string')
}
const isEvent = (o: Obj) => types(o).some((t) => /Event$/.test(t))

/** "2026-12-01T17:30:00-0500" -> "...-05:00"; Date.parse rejects the colon-less form. */
export function normaliseIsoDate(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim().replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
  return Number.isNaN(Date.parse(s)) ? null : s
}

/** An image URL; a bare origin ("https://pinkuk.com") is a template's empty value, not an image. */
function imageUrl(v: unknown): string | null {
  const u = firstUrl(v)
  try { return u && new URL(u).pathname.length > 1 ? u : null } catch { return null }
}

function firstUrl(v: unknown): string | null {
  if (typeof v === 'string' && /^https?:\/\//i.test(v)) return v
  if (Array.isArray(v)) for (const x of v) { const u = firstUrl(x); if (u) return u }
  if (v && typeof v === 'object') return firstUrl((v as Obj).url ?? (v as Obj)['@id'])
  return null
}

/**
 * Squarespace and some calendars publish the address as one string
 * ("15 Casco Street\nPortland, ME, 04101"). Read city/state only when a US
 * state code is followed by a 5-digit ZIP — anything less certain stays null,
 * and validate then rejects the row rather than placing it in a guessed city.
 */
export function usCityFromLine(raw: string): Partial<Pick<JsonLdEvent, 'city' | 'region' | 'postal' | 'country'>> {
  const segs = decodeEntities(raw).split(/[\n,]+/).map((x) => x.trim()).filter(Boolean)
  for (let i = 1; i < segs.length; i++) {
    const m = /^([A-Z]{2})(?:\s+(\d{5})(?:-\d{4})?)?$/.exec(segs[i])
    const zip = m?.[2] ?? (/^\d{5}(?:-\d{4})?$/.test(segs[i + 1] ?? '') ? segs[i + 1].slice(0, 5) : null)
    if (m && zip) return { city: segs[i - 1], region: m[1], postal: zip, country: 'US' }
  }
  return {}
}

function place(loc: unknown): Pick<JsonLdEvent, 'venueName' | 'street' | 'city' | 'region' | 'postal' | 'country' | 'lat' | 'lng' | 'online'> {
  const out = { venueName: null, street: null, city: null, region: null, postal: null, country: null, lat: null, lng: null, online: false } as ReturnType<typeof place>
  const locs = (Array.isArray(loc) ? loc : [loc]).filter((l): l is Obj => !!l && typeof l === 'object')
  const physical = locs.find((l) => !types(l).includes('VirtualLocation'))
  out.online = locs.some((l) => types(l).includes('VirtualLocation'))
  if (!physical) return out
  out.venueName = str(physical.name)
  const a = physical.address
  if (typeof a === 'string') {
    out.street = str(a)
    Object.assign(out, usCityFromLine(a))
  }
  else if (a && typeof a === 'object') {
    const ad = a as Obj
    out.street = str(ad.streetAddress)
    out.city = str(ad.addressLocality)
    out.region = str(ad.addressRegion)
    out.postal = str(ad.postalCode)
    const c = ad.addressCountry
    const cs = str(c && typeof c === 'object' ? (c as Obj).name : c)
    out.country = cs && /^[a-z]{2}$/i.test(cs) ? cs.toUpperCase() : cs
  }
  const g = physical.geo as Obj | undefined
  if (g && typeof g === 'object') { out.lat = num(g.latitude); out.lng = num(g.longitude) }
  return out
}

function organizerReceipt(value: unknown): Array<{name:string;url:string}> | null {
  const rows = Array.isArray(value) ? value : [value]
  if (!rows.length || rows.length > 8) return null
  const result: Array<{name:string;url:string}> = []
  for (const item of rows) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null
    const row = item as Obj
    const name = str(row.name), url = firstUrl(row.url)
    if (!types(row).includes('Organization') || !name || name.length>160 || !url || url.length>2048) return null
    result.push({name,url})
  }
  return result.sort((a,b)=>a.name.localeCompare(b.name)||a.url.localeCompare(b.url))
}

/**
 * Every schema.org Event on the page that starts at or after `notBefore`.
 * Walks @graph and nested arrays; an unparseable block is skipped, not fatal.
 */
export function extractJsonLdEvents(html: string, pageUrl: string, notBefore = new Date(0), includeOrganizerEvidence = false): JsonLdEvent[] {
  const out: JsonLdEvent[] = []
  const seen = new Set<string>()
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let json: unknown
    try { json = JSON.parse(m[1].trim()) } catch { continue }
    const stack: unknown[] = [json]
    while (stack.length) {
      const x = stack.pop()
      if (Array.isArray(x)) { stack.push(...x); continue }
      if (!x || typeof x !== 'object') continue
      const o = x as Obj
      for (const v of Object.values(o)) if (v && typeof v === 'object') stack.push(v)
      if (!isEvent(o)) continue
      // A ScreeningEvent often names only the film it presents.
      const work = o.workPresented as Obj | undefined
      const title = str(o.name) ?? (work && typeof work === 'object' ? str(work.name) : null)
      const start = normaliseIsoDate(o.startDate)
      if (!title || !start || Date.parse(start) < notBefore.getTime()) continue
      const url = firstUrl(o.url) ?? pageUrl
      const key = `${url}|${start}|${title}`
      if (seen.has(key)) {
        if (includeOrganizerEvidence) {
          const prior = out.find(e => e.url === url && e.start === start && e.title === title)
          if (prior && JSON.stringify(prior.publisherOrganizers) !== JSON.stringify(organizerReceipt(o.organizer)))
            prior.publisherOrganizers = null // conflicting duplicate claims fail closed
        }
        continue
      }
      seen.add(key)
      out.push({
        title,
        start,
        end: normaliseIsoDate(o.endDate),
        description: str(o.description),
        url,
        image: imageUrl(o.image) ?? (work && typeof work === 'object' ? imageUrl(work.image) : null),
        ...(str(o.eventStatus) ? { status: str(o.eventStatus) } : {}),
        ...place(o.location),
        ...(includeOrganizerEvidence ? {publisherOrganizers:organizerReceipt(o.organizer),sourcePage:pageUrl} : {}),
      })
    }
  }
  return out
}

/** A schema.org Place / LocalBusiness published as a page's own subject. */
export interface JsonLdPlace {
  name: string
  url: string
  /** The business's own site, when it differs from the page it was read from. */
  website: string | null
  phone: string | null
  description: string | null
  street: string | null
  city: string | null
  region: string | null
  postal: string | null
  country: string | null
  lat: number | null
  lng: number | null
}

const PLACE_TYPE = /(^Place$|LocalBusiness$|Store$|Shop$|BarOrPub$|NightClub$|Restaurant$|CafeOrCoffeeShop$|Hotel$|LodgingBusiness$|HealthClub$|DaySpa$|SportsActivityLocation$|EntertainmentBusiness$|CivicStructure$|CommunityCenter$)/

/**
 * Every top-level Place on the page: a LocalBusiness or Place that is the
 * page's subject. A Place nested as an Event's `location` is the event's
 * venue, read by extractJsonLdEvents, and is not returned here, or every
 * event page would also produce a venue row.
 */
export function extractJsonLdPlaces(html: string, pageUrl: string): JsonLdPlace[] {
  const out: JsonLdPlace[] = []
  const seen = new Set<string>()
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let json: unknown
    try { json = JSON.parse(m[1].trim()) } catch { continue }
    const roots: unknown[] = Array.isArray(json) ? json : [json]
    const top: Obj[] = []
    for (const r of roots) {
      if (!r || typeof r !== 'object') continue
      const g = (r as Obj)['@graph']
      if (Array.isArray(g)) top.push(...g.filter((x): x is Obj => !!x && typeof x === 'object'))
      else top.push(r as Obj)
    }
    for (const o of top) {
      if (isEvent(o) || !types(o).some((t) => PLACE_TYPE.test(t))) continue
      const name = str(o.name)
      if (!name) continue
      const loc = place(o)
      // A Place with no address and no coordinates cannot be located.
      if (!loc.street && !loc.city && loc.lat == null) continue
      const site = firstUrl(o.url)
      const key = `${name}|${loc.street ?? ''}|${loc.city ?? ''}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({
        name,
        url: pageUrl,
        website: site && site !== pageUrl ? site : null,
        phone: str(o.telephone),
        description: str(o.description),
        street: loc.street,
        city: loc.city,
        region: loc.region,
        postal: loc.postal,
        country: loc.country,
        lat: loc.lat,
        lng: loc.lng,
      })
    }
  }
  return out
}
