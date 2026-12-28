// Semantic similarity is not a recurring occurrence identity. A temporal veto
// needs independently distinct receipts from the same publisher and precise,
// disjoint source date windows; preserve exact publisher identity and uncertain
// festival windows rather than guessing from title similarity.
import type { RawCandidate } from './dedup-engine.ts'

type RecordValue = Record<string, unknown>
const asRecord = (value: unknown): RecordValue =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {}
const hour = 60 * 60 * 1000
const exactPrecisions = new Set([
  'day',
  'date',
  'date_only',
  'date-only',
  'datetime',
  'date_time',
  'time',
  'hour',
  'minute',
  'second',
  'exact',
  'timestamp',
])
const isSession = (value: unknown) => value === 'party' || value === 'fetish'
const mayBeFestival = (row: RecordValue) =>
  !!row.festival_id || !!row.parent_event_id ||
  /festival|pride|conference|convention|retreat|cruise|weekend/i.test(
    String(row.event_type ?? '') + ' ' + String(row.title ?? row.name ?? ''),
  )

function parseDate(value: unknown): number | null {
  // A date-only day is usable, but timezone-less times are not reliable.
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?))?$/.test(value)
  ) return null
  const datePart = value.slice(0, 10)
  const day = Date.parse(datePart)
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== datePart) return null
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? timestamp : null
}

function eventWindow(row: RecordValue, missingEndHours: number | null): { start: number; end: number } | null {
  const dates = asRecord(row.dates)
  const metadata = asRecord(row.metadata)
  const provenance = asRecord(asRecord(row.field_provenance).start_date)
  const dateStatus = row.date_status ?? metadata.date_status ?? dates.status
  if (dateStatus != null && dateStatus !== 'confirmed') return null
  const precision = row.start_date_precision ?? metadata.start_date_precision ?? provenance.precision
  if (precision != null && !exactPrecisions.has(String(precision))) return null
  const startValue = row.start_date ?? dates.start
  const start = parseDate(startValue)
  if (start == null) return null
  const endValue = row.end_date ?? dates.end
  if (endValue == null || endValue === '') {
    // A missing end never proves a point occurrence. Allow a full day for
    // single-session imports, two weeks for untyped agenda events, and do not
    // veto an explicitly multi-day/festival window without its end.
    return missingEndHours == null ? null : { start, end: start + missingEndHours * hour }
  }
  const end = parseDate(endValue)
  if (end == null || end < start) return null
  // Date-only end days include the full calendar day.
  const endPrecision = row.end_date_precision ?? metadata.end_date_precision ??
    asRecord(asRecord(row.field_provenance).end_date).precision
  const dayPrecision = (typeof endValue === 'string' && endValue.length === 10) ||
    ['day', 'date', 'date_only', 'date-only'].includes(String(endPrecision))
  return { start, end: end + (dayPrecision ? 24 * hour : 0) }
}

/** Minimum separation, in hours, between distinct same-publisher occurrences.
 * Null means there is no sufficiently reliable conflict evidence. */
export function semanticEventTimeGapHours(
  incoming: RecordValue,
  canonical: RecordValue,
  incomingSourceId: string | null | undefined,
  canonicalSamePublisherIds: Array<string | null | undefined>,
): number | null {
  if (
    !incomingSourceId || !canonicalSamePublisherIds.some((id) => !!id && id !== incomingSourceId) ||
    canonicalSamePublisherIds.includes(incomingSourceId)
  ) return null
  const missingEndHours = mayBeFestival(incoming) || mayBeFestival(canonical)
    ? null
    : isSession(incoming.event_type)
    ? 24
    : 14 * 24
  const a = eventWindow(incoming, missingEndHours)
  const b = eventWindow(canonical, missingEndHours)
  if (!a || !b) return null
  return Math.max(0, a.start - b.end, b.start - a.end) / hour
}

/** Do not override the deterministic blocker's existing time evidence. */
export function semanticOnlyEventIds(raws: RawCandidate[]): string[] {
  const deterministic = new Set(raws.filter((c) => c.match_type !== 'semantic').map((c) => c.entity_id))
  return [
    ...new Set(
      raws.filter((c) => c.match_type === 'semantic' && !deterministic.has(c.entity_id)).map((c) => c.entity_id),
    ),
  ]
}

/** Attach proven temporal conflicts to the same raw signals the engine fuses. */
export function applySemanticEventTimeGaps(
  raws: RawCandidate[],
  incoming: RecordValue,
  incomingSourceId: string,
  events: Array<RecordValue>,
  receipts: Array<{ event_id: string; source_entity_id: string | null }>,
): RawCandidate[] {
  const ids = new Set(semanticOnlyEventIds(raws))
  return raws.map((raw) => {
    if (!ids.has(raw.entity_id)) return raw
    const event = events.find((candidate) => candidate.id === raw.entity_id)
    if (!event) return raw
    const sourceIds = receipts.filter((receipt) => receipt.event_id === raw.entity_id).map((receipt) =>
      receipt.source_entity_id
    )
    return { ...raw, time_diff_hours: semanticEventTimeGapHours(incoming, event, incomingSourceId, sourceIds) }
  })
}
