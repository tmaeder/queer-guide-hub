import { format } from 'date-fns';
import { formatTimeInZone, formatDateInZone, getTimezoneAbbr } from '@/utils/timezone';

/**
 * A projected date is a listing site's guess (last year's date moved forward), not an
 * organiser's announcement. Show only the month; the exact day is not known yet.
 */
export function isDateProjected(event: unknown): boolean {
  return (event as { date_status?: unknown } | null)?.date_status === 'projected';
}

export function formatExpectedMonth(startDate: string, locale = 'en'): string {
  return new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(startDate));
}

/** Explicit source precision distinguishes an unknown time from an all-day event. */
export function hasPendingEventTime(event: { field_provenance?: unknown }): boolean {
  const provenance = event.field_provenance as
    { start_date?: { precision?: string; time_status?: string } } | null | undefined;
  return (
    provenance?.start_date?.precision === 'day' && provenance.start_date.time_status === 'pending'
  );
}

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

/**
 * Calendar bounds for automatically seeded event links. Timed events belong to
 * the venue's day, while date-only/pending listings retain their recorded
 * dates. A projected date is nobody's announcement, so it seeds nothing. Unknown or invalid timezone falls back to the recorded day,
 * never to the viewer's timezone.
 */
export function eventMeetDates(event: {
  start_date?: string | null;
  end_date?: string | null;
  timezone?: string | null;
  date_status?: unknown;
  field_provenance?: unknown;
}): { start: string; end: string } {
  if (isDateProjected(event)) return { start: '', end: '' };
  const { start_date, end_date, timezone } = event;
  const dateOnly =
    !start_date || hasPendingEventTime(event) || isDateOnlyEvent(start_date, end_date);
  const date = (value?: string | null): string => {
    if (!value) return '';
    if (dateOnly || !timezone) return value.slice(0, 10);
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
  };
  return { start: date(start_date), end: date(end_date ?? start_date) };
}

/**
 * Determines whether an event should be treated as "All Day" based on its UTC times.
 *
 * Patterns detected:
 *  - Classic: start 00:00 UTC, end 23:59 UTC
 *  - Midnight-to-midnight: both start and end at 00:00 UTC
 *  - Duration ≥ 23 h 50 m (covers minor offsets like 23:59:59)
 *  - End before or equal to start on the same day (wraparound / bad data)
 */
function isAllDayEvent(start: Date, end: Date | null): boolean {
  if (!end) {
    // No end time — treat as all-day if start is midnight UTC
    const sH = start.getUTCHours();
    const sM = start.getUTCMinutes();
    return sH === 0 && sM === 0;
  }

  const sH = start.getUTCHours();
  const sM = start.getUTCMinutes();
  const eH = end.getUTCHours();
  const eM = end.getUTCMinutes();

  // Classic midnight → 23:59
  if (sH === 0 && sM === 0 && eH === 23 && eM === 59) return true;

  // Both midnight (multi-day or identical)
  if (sH === 0 && sM === 0 && eH === 0 && eM === 0) return true;

  // Duration-based: ≥ 23h50m on the same calendar day or spanning days
  const diffMs = end.getTime() - start.getTime();
  if (diffMs >= 23 * 60 * 60 * 1000 + 50 * 60 * 1000) return true;

  // Same calendar day and end <= start (wraparound artefact, e.g. 4:00 PM – 3:59 PM)
  if (start.toDateString() === end.toDateString() && end.getTime() <= start.getTime()) {
    return true;
  }

  return false;
}

/**
 * Format an event's time portion for display.
 * Returns "All Day" for all-day events, otherwise "h:mm a - h:mm a".
 *
 * When `timezone` is provided, times are shown in the event's local timezone.
 * Otherwise uses browser local time.
 */
export function formatEventTime(
  startDate: string,
  endDate?: string | null,
  timezone?: string | null,
): string {
  const start = new Date(startDate);
  const end = endDate ? new Date(endDate) : null;

  if (isAllDayEvent(start, end)) return 'All Day';

  if (timezone) {
    const startStr = formatTimeInZone(startDate, timezone);
    const endStr = end ? formatTimeInZone(endDate!, timezone) : null;
    const abbr = getTimezoneAbbr(timezone, startDate);
    const suffix = abbr ? ` ${abbr}` : '';
    return endStr ? `${startStr} - ${endStr}${suffix}` : `${startStr}${suffix}`;
  }

  if (end) {
    return `${format(start, 'h:mm a')} - ${format(end, 'h:mm a')}`;
  }
  return format(start, 'h:mm a');
}

/**
 * Format an event date + time for combined display (used in GroupEventCard).
 * Multi-day events show date range; single-day events show "date - time".
 *
 * When `timezone` is provided, dates/times are shown in that timezone.
 */
export function formatEventDateTime(
  startDate: string,
  endDate?: string | null,
  timezone?: string | null,
): string {
  const start = new Date(startDate);
  const end = endDate ? new Date(endDate) : null;
  const allDay = isAllDayEvent(start, end);

  if (timezone) {
    const startDateStr = formatDateInZone(startDate, timezone);
    const endDateStr = end ? formatDateInZone(endDate!, timezone) : null;
    const abbr = getTimezoneAbbr(timezone, startDate);
    const suffix = abbr ? ` ${abbr}` : '';

    // Check if same day in the event timezone
    const sameDay = endDateStr && startDateStr === endDateStr;

    if (end && !sameDay) {
      return `${startDateStr} - ${endDateStr}`;
    }
    if (allDay) {
      return `${startDateStr} \u2022 All Day`;
    }
    const startTimeStr = formatTimeInZone(startDate, timezone);
    const endTimeStr = end ? formatTimeInZone(endDate!, timezone) : null;
    return endTimeStr
      ? `${startDateStr} \u2022 ${startTimeStr} - ${endTimeStr}${suffix}`
      : `${startDateStr} \u2022 ${startTimeStr}${suffix}`;
  }

  if (end && start.toDateString() !== end.toDateString()) {
    // Multi-day event
    return `${format(start, 'MMM d, yyyy')} - ${format(end, 'MMM d, yyyy')}`;
  }

  if (allDay) {
    return `${format(start, 'MMM d, yyyy')} \u2022 All Day`;
  }

  if (end) {
    return `${format(start, 'MMM d, yyyy')} \u2022 ${format(start, 'h:mm a')} - ${format(end, 'h:mm a')}`;
  }

  return format(start, 'MMM d, yyyy \u2022 h:mm a');
}
