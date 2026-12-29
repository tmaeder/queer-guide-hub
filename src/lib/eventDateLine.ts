import { eventTiming } from '@/lib/eventTiming';
import { isAgendaqIndexedSchedule } from '@/lib/agendaqSchedule';
import {
  eventMeetDates,
  formatExpectedMonth,
  eventBoundIsDateOnly,
  isDateProjected,
} from '@/lib/event-time';
import type { EventDateRow } from '@/hooks/useEventDates';

type CalendarRow = Pick<
  EventDateRow,
  | 'start_date'
  | 'end_date'
  | 'timezone'
  | 'date_status'
  | 'start_date_precision'
  | 'start_time_status'
  | 'end_date_precision'
  | 'schedule_source'
  | 'schedule_kind'
>;

export type RelatedCurrentEvent = CalendarRow & { title: string; start_date: string | null };

function provenance(row: CalendarRow) {
  return {
    start_date: { precision: row.start_date_precision, time_status: row.start_time_status },
    end_date: { precision: row.end_date_precision },
  };
}

function displayZone(row: CalendarRow): string {
  if (
    !row.start_date ||
    eventBoundIsDateOnly({ ...row, field_provenance: provenance(row) }, 'start_date')
  ) {
    return 'UTC';
  }
  try {
    return row.timezone
      ? new Intl.DateTimeFormat('en', { timeZone: row.timezone }).resolvedOptions().timeZone
      : 'UTC';
  } catch {
    return 'UTC';
  }
}

function yearOf(at: number, zone: string): string {
  return new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: zone }).format(at);
}

/** Match the venue's calendar day for timed events and the stored date for
 * date-only occurrences. Never deduplicate using a projected or invalid day. */
export function eventDayKey(row: CalendarRow): string | null {
  if (isAgendaqIndexedSchedule(row)) return null;
  if (!row.start_date || Number.isNaN(new Date(row.start_date).getTime())) return null;
  return eventMeetDates({ ...row, field_provenance: provenance(row) }).start || null;
}

const normTitle = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Recommendations come from caches and search indexes, which can still hold an
 * event that was merged into another one or taken down since. The events table
 * decides: no row for this reader, or a merged one, is not a recommendation.
 */
export function dropUnavailableEvents<C extends { id: string }>(
  cards: C[],
  dates: Map<string, EventDateRow> | undefined,
): C[] {
  if (!dates) return cards;
  return cards.filter((c) => {
    const row = dates.get(c.id);
    return Boolean(row) && !row?.duplicate_of_id;
  });
}

/**
 * Related-event cards for a detail page: drop any that cannot be told apart
 * from the current event (same title on the same date — a duplicate listing,
 * not an alternative), then put upcoming / on-now ones before ended and
 * cancelled ones. Order is otherwise kept.
 */
export function orderRelatedEvents<C extends { id: string; title: string }>(
  cards: C[],
  dates: Map<string, EventDateRow> | undefined,
  current: RelatedCurrentEvent,
  now: number = Date.now(),
): C[] {
  const currentKey = eventDayKey(current);
  const currentTitle = normTitle(current.title);
  const kept = cards.filter((c) => {
    if (normTitle(c.title) !== currentTitle || !currentKey) return true;
    const row = dates?.get(c.id);
    if (!row?.start_date) return true;
    return eventDayKey(row) !== currentKey;
  });
  const rank = (c: C) => {
    const row = dates?.get(c.id);
    if (!row?.start_date) return 1;
    const timing = eventTiming(row, now);
    if (isAgendaqIndexedSchedule(row)) return timing === 'cancelled' ? 2 : 1;
    return timing === 'upcoming' || timing === 'ongoing' ? 0 : 2;
  };
  return kept
    .map((c, i) => ({ c, i, r: rank(c) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ c }) => c);
}

/**
 * "Sat 6 Dec" plus a status word when it is not plainly upcoming, so two
 * occurrences of one recurring night can be told apart (and an ended or
 * cancelled one is not mistaken for the next date).
 */
export function eventDateLine(
  row: EventDateRow | undefined,
  locale: string,
  t: (key: string, fallback: string, options?: { month: string }) => string,
  now: number = Date.now(),
): string | null {
  // The rail has only the source span, not an indexed occurrence. Keep the
  // link and location, but never label the entire schedule as on now.
  if (!row?.start_date) return null;
  if (isAgendaqIndexedSchedule(row)) {
    return eventTiming(row, now) === 'cancelled' ? t('events.timing.cancelled', 'Cancelled') : null;
  }
  const start = new Date(row.start_date);
  if (Number.isNaN(start.getTime())) return null;
  const timing = eventTiming(row, now);
  if (isDateProjected(row)) {
    const month = t('events.dateExpected', 'Expected {{month}}', {
      month: formatExpectedMonth(row.start_date, locale),
    });
    return timing === 'cancelled'
      ? `${month} · ${t('events.timing.cancelled', 'Cancelled')}`
      : month;
  }
  const zone = displayZone(row);
  const opts: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: zone,
  };
  // Name the year unless it is this year; never fall back to the reader's zone.
  if (yearOf(start.getTime(), zone) !== yearOf(now, zone)) opts.year = 'numeric';
  let date: string;
  try {
    date = new Intl.DateTimeFormat(locale, opts).format(start);
  } catch {
    date = new Intl.DateTimeFormat('en', opts).format(start);
  }
  if (timing === 'cancelled') return `${date} · ${t('events.timing.cancelled', 'Cancelled')}`;
  if (timing === 'ended') return `${date} · ${t('events.timing.ended', 'Ended')}`;
  if (timing === 'ongoing') return `${date} · ${t('events.timing.ongoing', 'On now')}`;
  return date;
}
