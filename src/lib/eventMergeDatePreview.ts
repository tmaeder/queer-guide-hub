import {
  eventBoundCalendarDay,
  eventBoundIsDateOnly,
  eventBoundSourcePrecision,
  type EventDateBound,
  type EventDateBounds,
} from './eventDatePrecision';

const dateText = (d: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone,
  }).format(d);

/** Display only: preserve calendar-day markers, distinguish a genuine
 * midnight instant using the source precision contract, and never use the
 * operator's browser timezone for the source's clock. */
export function formatEventMergeBound(bounds: EventDateBounds, bound: EventDateBound): string {
  const value = bounds[bound];
  if (!value) return 'No date';
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
  const explicitDay = eventBoundSourcePrecision(bounds, bound) === 'day';
  if (!hasOffset && !explicitDay && !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return `${value} (timezone unavailable)`;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  if (eventBoundIsDateOnly(bounds, bound)) {
    const day = eventBoundCalendarDay(bounds, bound);
    const anchor = new Date(`${day}T00:00:00Z`);
    const provenance = bounds.field_provenance as
      Partial<Record<EventDateBound, { time_status?: unknown }>> | undefined;
    return `${dateText(anchor, 'UTC')} • ${provenance?.[bound]?.time_status === 'pending' ? 'Time pending' : 'All Day'}`;
  }
  // A malformed clock without an explicit offset is not a known instant.
  if (!hasOffset) return `${value} (timezone unavailable)`;
  let zone = bounds.timezone || 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
  } catch {
    zone = 'UTC';
  }
  const clock = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
    timeZone: zone,
  }).format(date);
  return `${dateText(date, zone)} • ${clock}`;
}

/** A synthesized automatic value that does not identify a source record has
 * no source precision. Show the stored value explicitly rather than infer a
 * local date or pretend that a midnight instant is all-day. */
export function formatUnattributedMergeDate(value: unknown): string {
  if (typeof value !== 'string' || !value) return 'No date';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return `${value} (timezone unavailable)`;
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? `${date.toISOString()} (source precision unavailable)`
    : value;
}
