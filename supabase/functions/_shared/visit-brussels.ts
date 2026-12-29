// The Visit Brussels LGBTQIA listing is a Vue page over publisher-owned
// machine data, not an unstructured calendar. Only exact source event IDs and
// date rows from their own detail objects are accepted; no text/model fallback.
import { decodeEntities } from './html-entities.ts'
import { htmlToText } from './ics-parse.ts'
import { zonedWallTimeToUtc } from './submission-event-time.ts'
import type { AgendaEvent } from './agenda-feeds.ts'

export const BRUSSELS_FEED = 'visit-brussels-lgbtqia'
const ORIGIN = 'https://www.visit.brussels'
const ZONE = 'Europe/Brussels'
const DETAIL = '/en/visitors/agenda/event-detail'
const PREFIX = 'visit-brussels-v1:'
const MAX_HTML = 6 * 1024 * 1024
const MAX_DETAIL_PAGES = 12
const CONCURRENCY = 4

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {}
const str = (v: unknown): string => typeof v === 'string' ? v.trim() : ''
const sourceId = (v: unknown): string | null =>
  typeof v === 'string' && /^\d{1,20}$/.test(v) ? v : null
const day = (v: unknown): string | null => {
  const s = str(v)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null
  const d = new Date(s + 'T00:00:00Z')
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null
}
const clock = (v: unknown): string | null => {
  const s = str(v)
  return /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(s) ? s : null
}
const clean = (v: unknown): string | undefined => {
  const s = str(v)
  return s ? htmlToText(s)?.trim().slice(0, 4_000) || undefined : undefined
}
const translation = (row: Obj): Obj => {
  const values = obj(row.translations)
  // Select a complete translation, not a mixture of unrelated objects.
  return str(obj(values.en).name) ? obj(values.en) : obj(values.fr)
}

/** Only the publisher's exact Vue binding is data. Decode once, never evaluate. */
function bindings(html: string, tag: 'vue-event-card' | 'vue-event-detail', attribute: ':card-object' | ':event'): Obj[] {
  if (html.length > MAX_HTML) throw new Error('Visit Brussels HTML exceeds parsing limit')
  const tags = html.matchAll(new RegExp(`<${tag}\\b[^>]*>`, 'g'))
  const rows: Obj[] = []
  const matcher = new RegExp(`(?:^|\\s)${attribute}="([^"]+)"`)
  for (const match of tags) {
    const value = match[0].match(matcher)?.[1]
    if (!value) continue
    try {
      const row = obj(JSON.parse(decodeEntities(value)))
      if (Object.keys(row).length) rows.push(row)
    } catch { /* Invalid structured data cannot establish any date. */ }
  }
  return rows
}

export interface BrusselsCard { id: string; url: string; title: string }

export function brusselsCards(html: string): BrusselsCard[] {
  const cards = new Map<string, BrusselsCard>()
  const ambiguous = new Set<string>()
  for (const row of bindings(html, 'vue-event-card', ':card-object')) {
    const id = sourceId(row.id)
    const t = translation(row)
    const title = clean(t.name)
    const slug = str(t.urlName)
    if (!id || !title || !/^[\p{L}\p{N}_-]{1,240}$/u.test(slug)) continue
    if (row.is_permanent === true || row.is_only_by_appointment === true || row.is_canceled === true) continue
    const card = { id, title, url: `${ORIGIN}${DETAIL}.${encodeURIComponent(slug)}.${id}` }
    const previous = cards.get(id)
    if (previous && (previous.title !== title || previous.url !== card.url)) ambiguous.add(id)
    else cards.set(id, card)
  }
  for (const id of ambiguous) cards.delete(id)
  return [...cards.values()].sort((a, b) => a.id.localeCompare(b.id))
}

function officialWebsite(value: unknown): string | undefined {
  try {
    const u = new URL(str(value))
    if (u.protocol === 'https:' && !u.username && !u.password &&
        u.pathname !== '/' && !['visit.brussels', 'www.visit.brussels'].includes(u.hostname)) return u.toString()
  } catch { /* An absent or malformed URL is not a website claim. */ }
  return undefined
}

export interface BrusselsDetailResult { known: boolean; events: AgendaEvent[] }

/** Dates belong to this exact publisher event ID and title, not adjacent text. */
export function brusselsOccurrences(html: string, card: BrusselsCard, nowMs: number): BrusselsDetailResult {
  const matches = bindings(html, 'vue-event-detail', ':event')
    .filter(row => sourceId(row.id) === card.id && clean(translation(row).name) === card.title)
  if (matches.length !== 1) return { known: false, events: [] }
  const row = matches[0]
  if (row.is_canceled === true || row.is_permanent === true || row.is_only_by_appointment === true) {
    return { known: true, events: [] }
  }
  if (!Array.isArray(row.dates)) return { known: false, events: [] }
  const t = translation(row)
  const fr = obj(obj(row.translations).fr)
  const description = clean(t.shortdescr) ?? clean(t.longdescr) ?? clean(fr.shortdescr) ?? clean(fr.longdescr)
  const place = obj(row.place)
  const placeT = translation(place)
  // A venue object that is also the organiser record can carry the parent's
  // address (Studio Varia is not Théâtre Varia's Rue du Sceptre building).
  // Keep no physical address/coordinates claim in that ambiguous case.
  const separatePlace = place.id != null && obj(row.organizer).id != null
    && String(place.id) !== String(obj(row.organizer).id)
  const city = clean(placeT.address_city) ?? 'Brussels'
  const venueName = separatePlace ? clean(placeT.name) : undefined
  const address = separatePlace ? clean(placeT.address_line1) : undefined
  const postalCode = separatePlace ? clean(placeT.address_zip) : undefined
  const sourceWebsite = officialWebsite(t.website) ?? officialWebsite(fr.website)
  const boundStart = day(row.date_start)
  const boundEnd = day(row.date_end)
  const exhibition = isExhibition(row)
  const seen = new Map<string, AgendaEvent>()
  let invalid = exhibition && ((row.date_start != null && !boundStart) || (row.date_end != null && !boundEnd))
  const conflicting = new Set<string>()
  for (const raw of row.dates) {
    const date = obj(raw)
    const d = day(date.day)
    if (!d || (boundStart && d < boundStart) || (boundEnd && d > boundEnd)) { invalid = true; continue }
    if (date.is_canceled === true) continue
    // Null explicitly denotes an event with no source clock. Never discard a
    // malformed supplied clock and reinterpret it as all-day.
    const time = clock(date.start)
    if (date.start !== null && !time) { invalid = true; continue }
    const start = time ? zonedWallTimeToUtc(`${d}T${time}`, ZONE) : d
    if (!start) { invalid = true; continue }
    if (Date.parse(start) < nowMs - 86_400_000) continue
    const endTime = clock(date.end)
    const parsedEnd = time && endTime ? zonedWallTimeToUtc(`${d}T${endTime}`, ZONE) : null
    const end = parsedEnd && Date.parse(parsedEnd) > Date.parse(start) ? parsedEnd : undefined
    // An explicit but unusable closing clock cannot support an exhibition span.
    if (exhibition && date.end != null && !end) { invalid = true; continue }
    // The source's stable event ID plus exact local occurrence; equal titles
    // at different venues or dates never become the same in-source identity.
    const id = `vb-${card.id}-${d}-${time ?? 'date'}`
    const event: AgendaEvent = {
      id, title: card.title, start, end, description,
      url: card.url, sourceWebsite, ticketUrl: '',
      venueName, address, postalCode, city, country: 'BE',
      timezone: time ? ZONE : undefined,
      // The raw occurrence receipt carries its source day and clock exactly;
      // source_date_evidence is not a generated text or the generic agenda.
      dateEvidence: d,
      dateEvidenceUrl: card.url,
      sourceOccurrence: { publisher_event_id: card.id, day: d, start: date.start, end: date.end ?? null },
      origin: 'visit_brussels_structured',
    }
    const existing = seen.get(id)
    if (existing && JSON.stringify(existing.sourceOccurrence) !== JSON.stringify(event.sourceOccurrence)) conflicting.add(id)
    else seen.set(id, event)
  }
  for (const id of conflicting) seen.delete(id)
  const known = !invalid && !conflicting.size
  const events = [...seen.values()]
  // An exhibition's `dates` are opening hours, not separate performances.
  // Keep its event-level identity even when only the final open day remains.
  if (exhibition) {
    if (!known || !events.length) return { known, events: [] }
    events.sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    const days = [...new Set(events.map(e => String(e.sourceOccurrence?.day)))].sort()
    const firstDay = days[0], lastDay = days[days.length - 1]
    const firstRows = events.filter(e => e.sourceOccurrence?.day === firstDay)
    const lastRows = events.filter(e => e.sourceOccurrence?.day === lastDay)
    const first = firstRows[0]
    // Multiple opening periods on the last day may overlap. Use the latest
    // explicit closing time, never the last opening time as a closing time.
    const firstClockKnown = firstRows.every(e => e.sourceOccurrence?.start != null)
    const lastClockKnown = lastRows.every(e => e.end !== undefined)
    const last = lastClockKnown
      ? [...lastRows].sort((a, b) => Date.parse(b.end!) - Date.parse(a.end!))[0]
      : undefined
    // If either endpoint clock is unknown, the source still establishes an
    // inclusive calendar-date range. Represent that range without invented
    // timestamps or mixed time precision.
    const timed = firstClockKnown && last !== undefined
    return {
      known,
      events: [{
        ...first,
        id: `vb-${card.id}-run`,
        start: timed ? first.start : firstDay,
        end: timed ? last.end : lastDay !== firstDay ? lastDay : undefined,
        timezone: timed ? ZONE : undefined,
        dateEvidence: firstDay === lastDay ? firstDay : `${firstDay}..${lastDay}`,
        sourceOccurrence: {
          publisher_event_id: card.id, kind: 'exhibition', day: firstDay, last_day: lastDay,
          start: firstClockKnown ? first.sourceOccurrence?.start ?? null : null,
          end: last?.sourceOccurrence?.end ?? null,
          open_days: days.length,
        },
      }],
    }
  }
  // Ambiguous/malformed occurrence data is not a successful full scan.
  return { known, events }
}

/** The publisher's main category 23 is "Exhibitions" (fr "Expositions"). */
function isExhibition(row: Obj): boolean {
  const main = obj(obj(row.categories).main)
  // A supplied, different category ID wins over an inconsistent label.
  if (main.id !== undefined && main.id !== null) return main.id === 23 || main.id === '23'
  const en = str(obj(main.translations).en).toLowerCase()
  return en === 'exhibitions' || en === 'exhibition'
}

interface Checkpoint { after: string | null; count: number; failed: boolean }
function checkpoint(value?: string | null): Checkpoint {
  const m = value?.match(/^visit-brussels-v1:(\d{1,20}|begin):(\d{1,6}):([01])$/)
  return m ? { after: m[1] === 'begin' ? null : m[1], count: Number(m[2]), failed: m[3] === '1' }
    : { after: null, count: 0, failed: false }
}

export interface BrusselsBatch {
  events: AgendaEvent[]
  hash: string
  partial: boolean
  total: number
  dropped: number
}

/** Bounded resumable cycle; even a legitimate empty batch advances its checkpoint. */
export async function scanBrussels(
  listing: string,
  readDetail: (url: string) => Promise<string>,
  saved: string | null,
  nowMs: number,
  deadline: number,
): Promise<BrusselsBatch> {
  const cards = brusselsCards(listing)
  if (!cards.length) throw new Error('no valid Visit Brussels structured cards')
  const prev = checkpoint(saved)
  const remaining = cards.filter(c => prev.after === null || c.id.localeCompare(prev.after) > 0)
  const selected = remaining.slice(0, MAX_DETAIL_PAGES)
  let after = prev.after
  let count = prev.count
  let failed = prev.failed
  let dropped = 0
  let completed = 0
  let known = 0
  const events: AgendaEvent[] = []
  for (let i = 0; i < selected.length; i += CONCURRENCY) {
    if (Date.now() >= deadline) break
    const batch = selected.slice(i, i + CONCURRENCY)
    const results = await Promise.allSettled(batch.map(async card => brusselsOccurrences(await readDetail(card.url), card, nowMs)))
    for (let j = 0; j < batch.length; j++) {
      after = batch[j].id
      completed++
      const r = results[j]
      if (r.status !== 'fulfilled') { dropped++; failed = true; continue }
      if (!r.value.known) { dropped++; failed = true }
      if (r.value.known || r.value.events.length) known++
      events.push(...r.value.events)
      count += r.value.events.length
    }
  }
  if (completed && !known) throw new Error('no exact Visit Brussels event detail could be verified')
  const more = completed < remaining.length
  const partial = more || failed
  const hash = more
    ? `${PREFIX}${after ?? 'begin'}:${count}:${failed ? 1 : 0}`
    : failed ? `${PREFIX}begin:0:0` : `${PREFIX}complete`
  return { events, hash, partial, total: count, dropped }
}
