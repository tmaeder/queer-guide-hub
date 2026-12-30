import { createHash } from 'node:crypto';

export const GAYCITIES_TIME_CONTRACT = 'gaycities-bound-time:v1';
export type DatePrecision = 'day' | 'minute';
export type BoundKind = 'day' | 'local-clock' | 'offset-clock' | 'legacy-double-clock';
export interface BoundEvidence {
  raw: string;
  kind: BoundKind;
  precision: DatePrecision;
  /** Local calendar label independent of the UTC storage sentinel. */
  local_day: string;
  /** Exact wall clock for timed events, never synthesized for date-only. */
  wall: string | null;
  iso: string;
}
export interface ArchiveCapture {
  url: string;
  timestamp: string;
  source_url: string;
  html_sha256: string;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?$/;
const DOUBLE = /^(\d{4}-\d{2}-\d{2}) 00:00:00T(\d{2}:\d{2}:\d{2})$/;

export function publisherEventUrl(value: string, numericId: string): URL | null {
  if (!/^\d+$/.test(numericId)) return null;
  try {
    const url = new URL(value);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      !/^(?:[a-z0-9-]+\.)?gaycities\.com$/.test(url.hostname) ||
      url.username || url.password || url.port ||
      !new RegExp(`^/events/${numericId}(?:[-/]|$)`).test(url.pathname)
    ) return null;
    url.search = '';
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

/** Record the actual final archive capture, not the requested CDX hint. */
export function waybackArchiveCapture(
  finalUrl: string,
  originalUrl: string,
  html: Uint8Array,
  numericId: string,
): ArchiveCapture | null {
  const original = publisherEventUrl(originalUrl, numericId);
  if (!original || !html.length) return null;
  const match = finalUrl.match(/^https:\/\/web\.archive\.org\/web\/(\d{14})(?:id_)?\/(https?:\/\/.+)$/);
  if (!match) return null;
  const captured = publisherEventUrl(match[2], numericId);
  if (!captured || captured.href !== original.href) return null;
  return {
    url: finalUrl,
    timestamp: match[1],
    source_url: original.href,
    html_sha256: createHash('sha256').update(html).digest('hex'),
  };
}

export function validArchiveCapture(
  value: ArchiveCapture | undefined,
  url: string,
  numericId: string,
): value is ArchiveCapture {
  if (!value || typeof value.url !== 'string' || !/^[a-f0-9]{64}$/.test(value.html_sha256)) return false;
  const source = publisherEventUrl(url, numericId);
  const m = value.url.match(/^https:\/\/web\.archive\.org\/web\/(\d{14})(?:id_)?\/(https?:\/\/.+)$/);
  const captured = m ? publisherEventUrl(m[2], numericId) : null;
  return !!source && !!captured && captured.href === source.href && value.source_url === source.href
    && m?.[1] === value.timestamp;
}

const formatter = (zone: string) => new Intl.DateTimeFormat('en-CA', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function formatWall(ms: number, fmt: Intl.DateTimeFormat): string {
  const parts = fmt.formatToParts(new Date(ms));
  const get = (key: string) => parts.find((part) => part.type === key)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}`;
}

function strictEpoch(wall: string): number | null {
  if (wall.startsWith('0000-')) return null;
  const ms = Date.parse(wall + 'Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 19) === wall ? ms : null;
}

/** Date-only is a UTC calendar sentinel with day precision; a source clock
 * remains a clock even if its true UTC instant happens to be midnight.
 * A local DST fold/gap is held, never silently normalized or chosen. */
export function gaycitiesBound(
  input: unknown,
  zone: string | null,
  legacyPrecision?: DatePrecision | 'unknown',
): BoundEvidence | null {
  if (typeof input !== 'string') return null;
  const raw = input.trim();
  if (legacyPrecision === 'unknown') return null;
  const date = DATE.test(raw) ? raw : legacyPrecision === 'day' && /^\d{4}-\d{2}-\d{2}T00:00:00$/.test(raw)
    ? raw.slice(0, 10) : null;
  if (date) {
    if (legacyPrecision === 'minute' || strictEpoch(date + 'T00:00:00') === null) return null;
    return { raw, kind: 'day', precision: 'day', local_day: date, wall: null, iso: date + 'T00:00:00.000Z' };
  }
  if (legacyPrecision === 'day' || !zone) return null;
  const double = raw.match(DOUBLE);
  const m = (double ? `${double[1]}T${double[2]}` : raw).match(CLOCK);
  if (!m) return null;
  const wall = `${m[1]}T${m[2]}:${m[3]}:${m[4] ?? '00'}`;
  const ms = strictEpoch(wall);
  if (ms === null) return null;
  let fmt: Intl.DateTimeFormat;
  try { fmt = formatter(zone); } catch { return null; }
  const offset = m[5];
  // A bare structured midnight can be an all-day importer sentinel. Only
  // explicit legacy clock evidence, an offset, or the known double format
  // establishes a genuine midnight without inventing its precision.
  if (!offset && !double && !legacyPrecision && wall.endsWith('T00:00:00')) return null;
  if (offset) {
    if (offset === '-00:00') return null;
    const instant = Date.parse(wall + offset);
    if (!Number.isFinite(instant)) return null;
    const local = formatWall(instant, fmt);
    // An explicit UTC value is already an absolute instant. A named venue
    // zone is not permission to reinterpret it. A non-UTC local offset must
    // agree with the named zone, otherwise hold for source review.
    if (offset !== 'Z' && local !== wall) return null;
    return { raw, kind: 'offset-clock', precision: 'minute', local_day: local.slice(0, 10), wall: local, iso: new Date(instant).toISOString() };
  }
  const offsets = new Set<number>();
  for (let hours = -48; hours <= 48; hours += 6) {
    const sample = ms + hours * 3_600_000;
    offsets.add(Date.parse(formatWall(sample, fmt) + 'Z') - sample);
  }
  const candidates = [...offsets].map((offsetMs) => ms - offsetMs)
    .filter((instant) => formatWall(instant, fmt) === wall);
  if (candidates.length !== 1) return null;
  return { raw, kind: double ? 'legacy-double-clock' : 'local-clock', precision: 'minute', local_day: wall.slice(0, 10), wall, iso: new Date(candidates[0]).toISOString() };
}

export function orderedGaycitiesBounds(start: BoundEvidence, end: BoundEvidence | null): boolean {
  return !end || (start.precision === 'minute' && end.precision === 'minute'
    ? end.iso > start.iso
    : end.local_day >= start.local_day);
}
