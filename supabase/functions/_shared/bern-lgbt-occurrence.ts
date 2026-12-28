// Bern's per-occurrence iCalendar export is stronger evidence than a
// title+date LLM ID. Do not shorten the general untyped-event window: fetch
// only the official, dated single-occurrence receipts for this one publisher.
import type { RawCandidate } from './dedup-engine.ts'
import { semanticOnlyEventIds } from './event-semantic-occurrence.ts'
import { parseComponents } from './ics-parse.ts'

type Row = Record<string, unknown>
type Source = { event_id: string; source_entity_id: string | null; source_url?: string | null }
type Load = (url: string) => Promise<string | null>
type Link = { url: string; series: string; date: string }
type Window = { uid: string; start: number; end: number }
const record = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}
const HOUR = 3_600_000
const SOURCE = 'agenda-bern-lgbt'
const MAX_BYTES = 128 * 1024
const MAX_CANDIDATES = 3
const MAX_BATCH_READS = 12
const MAX_BATCH_MS = 15_000
const normalizeTitle = (value: unknown) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toLowerCase() : ''

function link(value: unknown): Link | null {
  if (typeof value !== 'string') return null
  try {
    const u = new URL(value)
    if (u.origin !== 'https://bern.lgbt' || u.username || u.password || u.search || u.hash) return null
    const match = /^\/agenda\/veranstaltung\/([a-z0-9-]+)-(\d{4}-\d{2}-\d{2})\/ical\/$/.exec(u.pathname)
    if (!match) return null
    const day = Date.parse(match[2])
    if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== match[2]) return null
    return { url: u.href, series: match[1], date: match[2] }
  } catch { return null }
}

function preciseWindowInput(row: Row): boolean {
  const meta = record(row.metadata)
  const dates = record(row.dates)
  const provenance = record(row.field_provenance)
  const status = row.date_status ?? meta.date_status ?? dates.status
  if (status != null && status !== 'confirmed') return false
  if (row.festival_id || row.parent_event_id || /festival|pride|conference|convention|retreat|cruise|weekend/i.test(
    String(row.event_type ?? '') + ' ' + String(row.title ?? row.name ?? ''),
  )) return false
  const p = row.start_date_precision ?? meta.start_date_precision ?? record(provenance.start_date).precision
  if (p != null && !['minute', 'second', 'hour', 'time', 'datetime', 'date_time', 'exact', 'timestamp'].includes(String(p))) return false
  const start = row.start_date ?? dates.start
  return typeof start === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(start) &&
    Number.isFinite(Date.parse(start))
}

function confirmedWindow(body: string, receipt: Link, row: Row): Window | null {
  // Reject multi-component feeds, recurrence rules, unmapped time zones and
  // missing endings. A single export may be changed or invalid; check the
  // saved start (and any supplied end) against the publisher's exact instant.
  if ((body.match(/^BEGIN:VEVENT\r?$/gm) ?? []).length !== 1 ||
      (body.match(/^END:VEVENT\r?$/gm) ?? []).length !== 1) return null
  const components = parseComponents(body)
  if (components.length !== 1) return null
  const c = components[0]
  if (!/^\d+@bern\.lgbt$/i.test(c.uid) || c.rrule || c.recurrenceId || c.exdates.length ||
      (c.status && c.status.toUpperCase() !== 'CONFIRMED') || c.start.allDay || !c.end || c.end.allDay ||
      c.start.tzid !== 'Europe/Zurich' || c.end?.tzid !== 'Europe/Zurich' ||
      normalizeTitle(c.summary) !== normalizeTitle(row.title ?? row.name)) return null
  const day = c.start.raw.slice(0, 8)
  if (day !== receipt.date.replace(/-/g, '')) return null
  const start = Date.parse(c.start.iso), end = Date.parse(c.end.iso)
  const dates = record(row.dates)
  const suppliedEnd = row.end_date ?? dates.end
  if (start !== Date.parse(String(row.start_date ?? dates.start)) ||
      (suppliedEnd != null && suppliedEnd !== '' && end !== Date.parse(String(suppliedEnd))) ||
      !Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 24 * HOUR) return null
  return { uid: c.uid.toLowerCase(), start, end }
}

/** Public fixed-origin GET only. Fail-open to human review on unavailable or
 * invalid evidence; never follow redirects or read an unbounded response. */
export async function loadBernIcal(url: string): Promise<string | null> {
  if (!link(url)) return null
  try {
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000) })
    if (!res.ok || !/^text\/calendar\b/i.test(res.headers.get('content-type') ?? '') ||
        Number(res.headers.get('content-length')) > MAX_BYTES || !res.body) {
      await res.body?.cancel()
      return null
    }
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let size = 0, body = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_BYTES) { await reader.cancel(); return null }
      body += decoder.decode(value, { stream: true })
    }
    return body + decoder.decode()
  } catch { return null }
}

/** Reuse receipts in a single dedup batch and bound extra source work. A
 * depleted budget leaves the original review classification intact. */
export function createBernIcalLoader(load: Load = loadBernIcal): Load {
  const cache = new Map<string, Promise<string | null>>()
  let deadline: number | null = null
  return (url) => {
    if (cache.has(url)) return cache.get(url)!
    if (deadline == null) deadline = Date.now() + MAX_BATCH_MS
    if (cache.size >= MAX_BATCH_READS || Date.now() >= deadline) return Promise.resolve(null)
    const result = Promise.resolve().then(() => load(url)).catch(() => null)
    cache.set(url, result)
    return result
  }
}

/** Refine only surviving same-publisher semantic-only candidates. At most
 * four distinct source reads per staging item. Existing deterministic
 * evidence, unknown, projected or cross-source records are left alone. */
export async function applyBernIcalTimeGaps(
  raws: RawCandidate[],
  incoming: Row,
  sourceName: string,
  incomingSourceId: string,
  events: Row[],
  receipts: Source[],
  load: Load = loadBernIcal,
): Promise<RawCandidate[]> {
  if (sourceName !== SOURCE || !incomingSourceId || !preciseWindowInput(incoming)) return raws
  const a = link(record(incoming.metadata).url)
  if (!a) return raws
  const semantic = new Set(semanticOnlyEventIds(raws))
  const jobs: Array<{ id: string; receipt: Link; event: Row }> = []
  for (const event of events) {
    const id = String(event.id ?? '')
    if (!semantic.has(id) || !preciseWindowInput(event) || event.date_status !== 'confirmed' ||
        normalizeTitle(event.title) !== normalizeTitle(incoming.title ?? incoming.name) ||
        raws.some(r => r.entity_id === id && Math.abs(r.time_diff_hours ?? 0) > 48)) continue
    const rows = receipts.filter(r => r.event_id === id)
    if (!rows.length || rows.some(r => !r.source_entity_id || r.source_entity_id === incomingSourceId)) continue
    const identities = new Set(rows.map(r => r.source_entity_id))
    const urls = new Set(rows.map(r => r.source_url))
    if (identities.size !== 1 || urls.size !== 1) continue
    const b = link(rows[0].source_url)
    if (!b || a.series !== b.series || a.date === b.date) continue
    jobs.push({ id, receipt: b, event })
    if (jobs.length >= MAX_CANDIDATES) break
  }
  if (!jobs.length) return raws
  const get = async (url: string): Promise<string | null> => {
    try { return await load(url) } catch { return null }
  }
  const body = await get(a.url)
  const first = body && confirmedWindow(body, a, incoming)
  if (!first) return raws
  const results = await Promise.all(jobs.map(async job => {
    const body = await get(job.receipt.url)
    const second = body && confirmedWindow(body, job.receipt, job.event)
    if (!second || first.uid === second.uid) return null
    const gap = Math.max(0, first.start - second.end, second.start - first.end) / HOUR
    return gap > 48 ? { id: job.id, gap } : null
  }))
  return raws.map(raw => {
    const result = results.find(r => r?.id === raw.entity_id)
    return result ? { ...raw, time_diff_hours: result.gap } : raw
  })
}
