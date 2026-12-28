/**
 * Event editor dates are venue wall-clock times, never browser-local times.
 * UTC storage is preserved until the editor actually enters a new date/time.
 */
import { isValidTimezone } from '@/utils/timezone';
import { isDateOnlyEvent } from '@/lib/event-time';

export type EventDateFieldName = 'start_date' | 'end_date';
export type EventDatePrecision = 'day' | 'minute';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const WALL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const OFFSET = /(?:Z|[+-]\d{2}:\d{2})$/i;

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export function validEventEditorZone(value: unknown): string | null {
  const zone = typeof value === 'string' ? value.trim() : '';
  return zone && isValidTimezone(zone) ? zone : null;
}

export function validCalendarDay(value: string): boolean {
  if (!DAY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Return a source clock for an instant, including the correct local calendar day. */
export function instantToEventWall(value: string, zone: string): string {
  const d = new Date(value);
  if (!OFFSET.test(value) || Number.isNaN(d.getTime()) || !isValidTimezone(zone)) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}

/** All UTC instants that round-trip to the entered venue wall time. A spring
 * gap has zero; an autumn fold has two. Sampling nearby offsets, including
 * non-hour offsets, avoids silently normalising or selecting a DST instant. */
export function eventWallCandidates(wall: string, zone: string): string[] {
  if (!WALL.test(wall) || !validCalendarDay(wall.slice(0, 10)) || !isValidTimezone(zone)) return [];
  const parsed = new Date(`${wall}:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 16) !== wall) return [];
  const ms = parsed.getTime();
  const offsets = new Set<number>();
  for (const hours of [-36, -24, -12, 0, 12, 24, 36]) {
    const sample = ms + hours * 3_600_000;
    const sampleWall = instantToEventWall(new Date(sample).toISOString(), zone);
    if (!sampleWall) continue;
    offsets.add(Date.parse(`${sampleWall}:00Z`) - sample);
  }
  return [...offsets]
    .map((offset) => new Date(ms - offset).toISOString())
    .filter((iso) => instantToEventWall(iso, zone) === wall)
    .sort();
}

export function isEventWallDraft(value: unknown): value is string {
  return typeof value === 'string' && WALL.test(value) && !OFFSET.test(value);
}

/** Existing explicit source precision takes precedence over midnight heuristics.
 * Legacy midnight bounds retain the same calendar day as the public event view. */
export function editorEventPrecision(
  name: EventDateFieldName,
  value: unknown,
  values: Record<string, unknown>,
): EventDatePrecision {
  const provenance = object(values.field_provenance);
  const precision = object(provenance[name]).precision;
  if (precision === 'day') return 'day';
  if (precision === 'minute' || precision === 'datetime') return 'minute';
  if (typeof value === 'string' && DAY.test(value)) return 'day';
  const startPrecision = object(provenance.start_date).precision;
  if (name === 'end_date' && (startPrecision === 'minute' || startPrecision === 'datetime')) {
    return 'minute';
  }
  const start = typeof values.start_date === 'string' ? values.start_date : '';
  const end = typeof values.end_date === 'string' ? values.end_date : null;
  return start && isDateOnlyEvent(start, end) ? 'day' : 'minute';
}

/** User-confirmed editor changes must not masquerade as crawler evidence.
 * Preserve the prior publisher receipt, plus all unrelated provenance fields.
 * No precision/receipt is changed simply by rendering an existing record. */
export function editorDateProvenance(
  values: Record<string, unknown>,
  name: EventDateFieldName,
  precision: EventDatePrecision,
  value: string,
): Record<string, unknown> {
  const provenance = object(values.field_provenance);
  const prior = object(provenance[name]);
  const priorReceipt = prior.source === 'admin:cms-editor' ? prior.previous_source_evidence : prior;
  return {
    ...provenance,
    [name]: {
      source: 'admin:cms-editor',
      precision,
      time_status: precision === 'day' ? 'pending' : 'confirmed',
      value,
      ...(priorReceipt && Object.keys(object(priorReceipt)).length
        ? { previous_source_evidence: priorReceipt }
        : {}),
    },
  };
}

/** Date-only values are stored as UTC calendar sentinels, never local midnight. */
export function eventEditorDateOnlyIso(
  day: string,
  previous: unknown,
  name: EventDateFieldName,
): string | null {
  if (!validCalendarDay(day)) return null;
  // Preserve the legacy inclusive end-of-day sentinel if the source already
  // stored one. Otherwise no invented hours: use UTC midnight.
  const old = typeof previous === 'string' ? new Date(previous) : null;
  const endOfDay =
    name === 'end_date' && old && old.getUTCHours() === 23 && old.getUTCMinutes() === 59;
  return `${day}T${endOfDay ? old!.toISOString().slice(11) : '00:00:00.000Z'}`;
}
