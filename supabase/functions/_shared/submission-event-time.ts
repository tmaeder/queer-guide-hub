// submission-event-time — give a community event's times the place's offset.
//
// A link or flyer scan reads times off the page as wall-clock local time and
// submits them without an offset ("2027-01-15T22:00:00"). pipeline-normalize
// runs `new Date(...)` on that, and edge functions run in UTC, so 22:00 in
// Berlin was stored as 22:00 UTC and shown as 23:00 (24:00 in summer). That
// shifted all 26 Lab.Oratory nights published on 2026-12-11.
//
// The stager knows the event's place (venue or city), so it resolves the time
// zone there and rewrites naive times as UTC instants. A time that already
// carries an offset or "Z" is left alone. When no time zone can be found the
// times are left as they are and the caller counts it.
//
// Pure (no Deno/network) so it is unit-testable; the caller looks up the zone.

const NAIVE_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/

/** True for a date-time with no offset and no "Z". A bare date is not naive time. */
export function isNaiveDateTime(v: unknown): v is string {
  return typeof v === 'string' && NAIVE_RE.test(v.trim())
}

/** True when `tz` is an IANA zone this runtime knows. */
export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz.trim() || !tz.includes('/')) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0)
    return true
  } catch {
    return false
  }
}

/** Offset of `tz` from UTC at instant `ms`, in milliseconds (east positive). */
function zoneOffsetMs(ms: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms))
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return asUtc - Math.floor(ms / 1000) * 1000
}

/**
 * The UTC instant of wall-clock time `naive` in `tz`, as an ISO string.
 * "24:00" means midnight at the end of that day. Returns null when either
 * input is unusable.
 */
export function zonedWallTimeToUtc(naive: string, tz: string): string | null {
  const m = NAIVE_RE.exec(naive.trim())
  if (!m || !isValidTimeZone(tz)) return null
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? '0'].map(Number)
  if (h > 24 || mi > 59 || s > 59 || (h === 24 && (mi > 0 || s > 0))) return null
  const wall = Date.UTC(y, mo - 1, d, h, mi, s)
  if (Number.isNaN(wall)) return null
  // Two passes: the first guess can sit on the other side of a DST change.
  let utc = wall - zoneOffsetMs(wall, tz)
  utc = wall - zoneOffsetMs(utc, tz)
  return new Date(utc).toISOString()
}

/**
 * Rewrites a submission's naive start/end times in `tz`. Returns the fields
 * to merge into the submission, or null when there is nothing to change.
 */
export function localizeSubmissionTimes(
  data: Record<string, unknown>,
  tz: string,
): Record<string, unknown> | null {
  if (!isValidTimeZone(tz)) return null
  const out: Record<string, unknown> = {}
  for (const key of ['start_date', 'end_date'] as const) {
    const v = data[key]
    if (!isNaiveDateTime(v)) continue
    const utc = zonedWallTimeToUtc(v, tz)
    if (utc) out[key] = utc
  }
  if (Object.keys(out).length === 0) return null
  out.timezone = tz
  return out
}
