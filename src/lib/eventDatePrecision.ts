/** Date-only imports keep their calendar days independent of viewer timezone. */
export function isDateOnlyEvent(startDate: string, endDate?: string | null): boolean {
  const start = new Date(startDate);
  if (start.getUTCHours() !== 0 || start.getUTCMinutes() !== 0 || start.getUTCSeconds() !== 0)
    return false;
  if (!endDate) return true;
  const end = new Date(endDate);
  return (
    (end.getUTCHours() === 0 && end.getUTCMinutes() === 0) ||
    (end.getUTCHours() === 23 && end.getUTCMinutes() === 59)
  );
}

export type EventDateBound = 'start_date' | 'end_date';
export type EventDateBounds = {
  start_date?: string | null;
  end_date?: string | null;
  timezone?: string | null;
  field_provenance?: unknown;
};

/** Explicit source precision is per bound. A genuine UTC-midnight instant
 * must not be reclassified as an undated local clock. */
export function eventBoundSourcePrecision(
  event: EventDateBounds,
  bound: EventDateBound,
): 'day' | 'minute' | 'datetime' | undefined {
  const provenance = event.field_provenance as
    Partial<Record<EventDateBound, { precision?: unknown }>> | null | undefined;
  const value = provenance?.[bound]?.precision;
  if (value === 'date') return 'day'; // legacy organiser-submission spelling
  return value === 'day' || value === 'minute' || value === 'datetime' ? value : undefined;
}

/** Only use legacy midnight inference where the bound has no explicit precision.
 * A date-only end does not make a timed start a date-only event, or vice versa. */
export function eventBoundIsDateOnly(event: EventDateBounds, bound: EventDateBound): boolean {
  const value = event[bound];
  if (!value) return false;
  const explicit = eventBoundSourcePrecision(event, bound);
  if (explicit) return explicit === 'day';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return true;
  const other = eventBoundSourcePrecision(
    event,
    bound === 'start_date' ? 'end_date' : 'start_date',
  );
  if (other === 'minute' || other === 'datetime') return false;
  if (other === 'day') {
    const d = new Date(value);
    return (
      (d.getUTCHours() === 0 &&
        d.getUTCMinutes() === 0 &&
        (bound === 'end_date' || d.getUTCSeconds() === 0)) ||
      (bound === 'end_date' && d.getUTCHours() === 23 && d.getUTCMinutes() === 59)
    );
  }
  return Boolean(event.start_date && isDateOnlyEvent(event.start_date, event.end_date));
}

/** Date-only source markers stay on their recorded date. Timed instants use
 * the requested zone; unknown/invalid zone never leaks the viewer's clock. */
export function eventBoundCalendarDay(
  event: EventDateBounds,
  bound: EventDateBound,
  timezone = event.timezone,
): string {
  const value = event[bound];
  if (!value) return '';
  if (eventBoundIsDateOnly(event, bound) || !timezone) return value.slice(0, 10);
  try {
    const parts = new Intl.DateTimeFormat('en', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(value));
    const part = (type: string) => parts.find((p) => p.type === type)?.value;
    return `${part('year')}-${part('month')}-${part('day')}`;
  } catch {
    return value.slice(0, 10);
  }
}

/** For machine-readable dates only explicit day evidence changes the shape.
 * Legacy UTC sentinels retain the existing machine timestamp contract. */
export function eventBoundMachineDate(
  event: EventDateBounds,
  bound: EventDateBound,
): string | undefined {
  const value = event[bound];
  if (!value) return undefined;
  const explicit = eventBoundSourcePrecision(event, bound);
  const legacyDayEnd =
    bound === 'end_date' &&
    !explicit &&
    eventBoundSourcePrecision(event, 'start_date') === 'day' &&
    eventBoundIsDateOnly(event, bound);
  return explicit === 'day' || legacyDayEnd ? value.slice(0, 10) : value;
}

/** Projected events expose a calendar month, never their guessed day. */
export function formatExpectedMonth(startDate: string, locale = 'en'): string {
  return new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(startDate));
}
