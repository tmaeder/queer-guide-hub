type ObjectValue = Record<string, unknown>;
const asObject = (value: unknown): ObjectValue | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as ObjectValue : null;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const WALL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

interface Bound {
  precision: 'day' | 'minute';
  local_day: string;
  wall: string | null;
  iso: string;
}

/** The commit RPC independently verifies raw receipt, canonical geometry,
 * unique clock and offset. This validation adapter only preserves the typed
 * calendar-vs-clock contract through the existing stage date/pride checks. */
export function gaycitiesStagingBounds(
  source: unknown, sourceId: unknown, normalized: ObjectValue,
): { start: Bound; end: Bound | null } | 'invalid' | null {
  if (source !== 'gaycities' || typeof sourceId !== 'string' || !/^\d+$/.test(sourceId)) return null;
  const meta = asObject(normalized.metadata);
  const contract = asObject(meta?.gaycities_time_contract);
  if (contract?.version !== 'gaycities-bound-time:v1' || contract.source_id !== sourceId) return 'invalid';
  const bound = (value: unknown, expected: unknown): Bound | null => {
    const v = asObject(value);
    if (!v || (v.precision !== 'day' && v.precision !== 'minute') ||
      typeof v.iso !== 'string' || v.iso !== expected || !Number.isFinite(Date.parse(v.iso)) ||
      typeof v.local_day !== 'string' || !DAY.test(v.local_day)) return null;
    if (v.precision === 'day' ? v.wall != null || v.iso !== v.local_day + 'T00:00:00.000Z'
      : typeof v.wall !== 'string' || !WALL.test(v.wall) || v.wall.slice(0, 10) !== v.local_day) return null;
    return v as unknown as Bound;
  };
  const start = bound(contract.start, normalized.start_date);
  const end = normalized.end_date == null && contract.end == null ? null : bound(contract.end, normalized.end_date);
  if (!start || (end === null && (normalized.end_date != null || contract.end != null))) return 'invalid';
  return { start, end };
}

export function gaycitiesDateReversed(start: Bound, end: Bound): boolean {
  return start.precision === 'day' || end.precision === 'day'
    ? end.local_day < start.local_day
    : Date.parse(end.iso) <= Date.parse(start.iso);
}

export function gaycitiesCalendarRuleValue(bound: Bound | null): string {
  // Pride warnings use UTC getters; feed the original venue wall components
  // with an explicit Z only for that calculation, never for database writes.
  return !bound ? '' : bound.precision === 'day' ? bound.local_day : bound.wall + 'Z';
}
