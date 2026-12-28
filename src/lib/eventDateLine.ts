import { eventTiming } from '@/lib/eventTiming';
import type { EventDateRow } from '@/hooks/useEventDates';

function yearOf(at: number, zone?: string | null): string {
  try {
    return new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: zone ?? undefined }).format(
      at,
    );
  } catch {
    return String(new Date(at).getFullYear());
  }
}

/** Calendar date key in the row's zone, for "same date" comparisons. */
export function eventDayKey(startDate: string, zone?: string | null): string | null {
  const d = new Date(startDate);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: zone ?? undefined }).format(d);
  } catch {
    return startDate.slice(0, 10);
  }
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
  current: { title: string; start_date: string | null; timezone?: string | null },
  now: number = Date.now(),
): C[] {
  const currentKey = current.start_date ? eventDayKey(current.start_date, current.timezone) : null;
  const currentTitle = normTitle(current.title);
  const kept = cards.filter((c) => {
    if (normTitle(c.title) !== currentTitle || !currentKey) return true;
    const row = dates?.get(c.id);
    if (!row?.start_date) return true;
    return eventDayKey(row.start_date, row.timezone) !== currentKey;
  });
  const rank = (c: C) => {
    const row = dates?.get(c.id);
    if (!row?.start_date) return 1;
    const timing = eventTiming(row, now);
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
  t: (key: string, fallback: string) => string,
  now: number = Date.now(),
): string | null {
  if (!row?.start_date) return null;
  const start = new Date(row.start_date);
  if (Number.isNaN(start.getTime())) return null;
  const opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
  if (row.timezone) opts.timeZone = row.timezone;
  // Name the year unless it is this year: "Sat 6 Dec" on a 2031 occurrence
  // reads as next week.
  if (yearOf(start.getTime(), row.timezone) !== yearOf(now, row.timezone)) opts.year = 'numeric';
  let date: string;
  try {
    date = new Intl.DateTimeFormat(locale, opts).format(start);
  } catch {
    date = new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(start);
  }
  const timing = eventTiming(row);
  if (timing === 'cancelled') return `${date} · ${t('events.timing.cancelled', 'Cancelled')}`;
  if (timing === 'ended') return `${date} · ${t('events.timing.ended', 'Ended')}`;
  if (timing === 'ongoing') return `${date} · ${t('events.timing.ongoing', 'On now')}`;
  return date;
}
