import tzLookup from 'npm:tz-lookup@6.1.25'
import { SOURCE_ORIGIN, type SourceRecord } from './parse.ts'

export type StagedRecord = { raw: SourceRecord; normalized: SourceRecord; table: 'venues' | 'events'; needs_review: boolean }
const CATEGORIES: Record<string, string> = { bars: 'bar', 'clubs-parties': 'club', services: 'other', 'cruising-fetish': 'cruising', saunas: 'sauna', shops: 'shop', restaurants: 'restaurant', 'landmarks-history': 'outdoor', 'hotels-resorts': 'hotel', cafes: 'cafe', 'trans-resources': 'community_center', 'sex-shops': 'shop', beaches: 'outdoor', gyms: 'gym' }
const GEO_CORRECTIONS: Record<string, { city: string; country: string }> = {
  '34480dce-b4b1-41c3-87b6-c01c6bce4a61': { city: 'Lottstetten', country: 'DE' },
  '9d486ff1-450b-4ef6-8623-999e6a068dde': { city: 'Lottstetten', country: 'DE' },
  'f2b7ba87-b161-46c0-bea1-cd9ef05e0c4f': { city: 'Arosa', country: 'CH' },
}
const BAD_GOOGLE_IDS = new Set(['ChIJx_Mfk_aUC0cRfatgc9zH6Ew'])
const text = (v: unknown) => typeof v === 'string' && v.trim() ? v.trim() : undefined
const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : undefined
const website = (v: unknown) => { try { const u = new URL(String(v)); return ['http:', 'https:'].includes(u.protocol) ? String(v).trim() : undefined } catch { return undefined } }

export function isEventSeries(categories: string[], description = ''): boolean {
  if (!categories.some(c => ['clubs-parties', 'pride'].includes(c)) || categories.some(c => ['bars', 'hotels-resorts', 'cafes', 'saunas'].includes(c))) return false
  const subject = /\b(nonprofit|organization|association|centre|center|party bar|bar|pub|nightclub|club venue|venue|club night|club|restaurant|cafe|café|party series|event series|party collective|party|festival|celebration|parade|street fair|competition|communal dinner)\b/i.exec(description.slice(0, 240))?.[1].toLowerCase()
  return !!subject && ['party series', 'event series', 'party collective', 'party', 'club night', 'festival', 'celebration', 'parade', 'street fair', 'competition', 'communal dinner'].includes(subject)
    && (categories.includes('pride') || /\b(series|recurring|annual|monthly|weekly|roving|rotating|collective)\b|\b(party|night)[^.!?]{0,65}\b(held at|at)\b/i.test(description.slice(0, 240)))
}

export function eventTimestamp(day: unknown, time: unknown, timezone: string | undefined): string | undefined {
  if (!text(day)) return undefined
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day)) || new Date(String(day)).toISOString().slice(0, 10) !== day) throw new Error('Invalid event date')
  // The app's date-only contract is UTC midnight, not a fabricated local start time.
  if (!text(time)) return String(day)
  if (!timezone || !/^\d{2}:\d{2}(?::\d{2})?$/.test(String(time))) throw new Error('Event time needs a valid time and timezone')
  const naive = Date.parse(`${day}T${time}Z`)
  if (!Number.isFinite(naive)) throw new Error('Invalid event time')
  const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
  let utc = naive
  for (let i = 0; i < 3; i++) {
    const local = Date.parse(fmt.format(new Date(utc)).replace(' ', 'T') + 'Z')
    if (local === naive) break
    utc += naive - local
  }
  if (fmt.format(new Date(utc)).replace(' ', 'T') !== `${day}T${String(time).length === 5 ? `${time}:00` : time}`) throw new Error('Nonexistent local event time')
  return new Date(utc).toISOString()
}

export function normalize(raw: SourceRecord): StagedRecord | null {
  const id = String(raw.id ?? '').toLowerCase()
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error('Missing stable source UUID')
  const city = raw._city as SourceRecord
  if (!city || !/^[a-z0-9-]+$/.test(String(city.slug))) throw new Error('Missing source city')
  const dated = raw._kind === 'event' || typeof raw.start_date === 'string'
  if (dated && raw.is_published === false) return null
  const name = text(dated ? raw.title : raw.name)
  if (!name) throw new Error('Source record is missing its name')
  const categories = Array.isArray(raw.categories) ? raw.categories.map(String) : []
  const desc = text(raw.description) ?? text(raw.tagline)
  const series = isEventSeries(categories, desc)
  const event = dated || series
  const location: SourceRecord = { city: text(city.name), country: text(city.country_code), state: text(city.state_province), address: text(raw.address) }
  if (GEO_CORRECTIONS[id]) Object.assign(location, GEO_CORRECTIONS[id])
  const lat = number(raw.lat), lng = number(raw.lng)
  if (lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) Object.assign(location, { lat, lng })
  const tzLat = lat ?? number(city.lat), tzLng = lng ?? number(city.lng)
  if (tzLat !== undefined && tzLng !== undefined && Math.abs(tzLat) <= 90 && Math.abs(tzLng) <= 180) location.timezone = tzLookup(tzLat, tzLng)
  const slug = String(raw.slug ?? '')
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error('Invalid source record slug')
  const url = `${SOURCE_ORIGIN}/${city.slug}/${dated ? 'events/' : ''}${slug}`
  const google = text(raw.google_place_id)
  const instagram = text(raw.instagram)?.replace(/^https?:\/\/(?:www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/\/$/, '')
  const metadata: SourceRecord = { id, url, data_source: 'lavenderatlas', source_city_name: city.name, source_city_slug: city.slug, source_categories: categories, source_record: raw, instagram: text(raw.instagram), hours_text: text(raw.hours), source_status: raw.status, start_time_known: !!text(raw.start_time), end_time_known: !!text(raw.end_time) }
  if (google && !BAD_GOOGLE_IDS.has(google)) metadata.google_place_id = google
  if (google && BAD_GOOGLE_IDS.has(google)) { metadata.excluded_google_place_id = google; metadata.source_quality_warning = 'Identifier reused by different venues in different countries.' }
  if (GEO_CORRECTIONS[id]) metadata.location_correction_note = 'Use the explicitly named locality rather than its surrounding city guide.'
  const n: SourceRecord = { entityType: event ? 'event' : 'venue', sourceId: id, sourceName: 'lavenderatlas', name, description: desc, location, contacts: { phone: text(raw.phone), website: website(raw.website) }, tags: ['queer-friendly'], metadata }
  if (instagram && /^[A-Za-z0-9._]{1,30}$/.test(instagram) && !/^(?:p|reel|reels|stories|explore|accounts|direct|tv)$/i.test(instagram)) n.social_links = { instagram: `https://www.instagram.com/${instagram}/` }
  if (event) {
    const start = dated ? eventTimestamp(raw.start_date, raw.start_time, location.timezone as string) : undefined
    const end = dated && !(raw.end_date === raw.start_date && text(raw.start_time) && !text(raw.end_time)) ? eventTimestamp(raw.end_date, raw.end_time, location.timezone as string) : undefined
    if (start && end && Date.parse(end) < Date.parse(start)) throw new Error('Event end precedes start')
    Object.assign(n, { title: name, event_type: /film|cinema|cineffable|reeling|newfest|gaze|mix nyc|aglif/i.test(name) ? 'festival' : /pride|csd/i.test(name) ? 'pride' : 'other', start_date: start, end_date: end, dates: { start, end }, website: website(raw.url) ?? website(raw.website), ticket_url: website(raw.ticket_url), venue_name: text(raw.venue_name), edition: start?.slice(0, 4) })
    metadata.start_date_precision = start ? text(raw.start_time) ? 'time' : 'day' : undefined
    metadata.end_date_precision = end ? text(raw.end_time) ? 'time' : 'day' : undefined
    if (!start) metadata.import_note = 'Undated directory listing or event series; hold for review without inventing an occurrence date.'
  } else {
    n.category = categories.map(c => CATEGORIES[c]).find(Boolean) ?? 'other'
    const hours = text(raw.hours)
    // Verbatim published hours; never infer a weekly schedule or refresh time into the hash.
    if (hours && /\d/.test(hours) && !/permanently closed|temporarily closed|closed indefinitely/i.test(hours)) n.hours = { source: 'lavenderatlas', display: hours }
  }
  // _kind is adapter bookkeeping and must not cause the original import to look changed.
  const sourceRaw = { ...raw }; delete sourceRaw._kind
  return { raw: sourceRaw, normalized: n, table: event ? 'events' : 'venues', needs_review: event && !n.start_date || raw.status === 'closed' || raw.status === 'inactive' }
}
