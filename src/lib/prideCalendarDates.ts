import { eventBoundCalendarDay, formatExpectedMonth } from '@/lib/eventDatePrecision';
import type { PrideCalendarEvent } from '@/hooks/usePrideCalendar';

type PrideDateEvent = Pick<
  PrideCalendarEvent,
  | 'start_date'
  | 'end_date'
  | 'timezone'
  | 'date_status'
  | 'start_precision'
  | 'end_precision'
  | 'verification_status'
>;

type ExpectedMonthLabel = (month: string) => string;
const englishExpected: ExpectedMonthLabel = (month) => `Expected ${month}`;

/** Date confirmation is not overall listing verification. Keep the legacy
 * verification flag only when no explicit date status is present. */
export function isPrideDateProjected(event: PrideDateEvent): boolean {
  return event.date_status === 'projected';
}

export function isPrideDateEstimated(event: PrideDateEvent): boolean {
  if (isPrideDateProjected(event)) return true;
  if (event.date_status === 'confirmed') return false;
  return event.verification_status !== 'verified';
}

/** The query fetches only precision scalars, not the source provenance object. */
function calendarAnchor(event: PrideDateEvent, bound: 'start_date' | 'end_date'): Date | null {
  const day = eventBoundCalendarDay(
    {
      start_date: event.start_date,
      end_date: event.end_date,
      timezone: event.timezone,
      field_provenance: {
        start_date: { precision: event.start_precision },
        end_date: { precision: event.end_precision },
      },
    },
    bound,
  );
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T12:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day ? null : date;
}

function format(date: Date, locale: string, fields: Intl.DateTimeFormatOptions): string {
  const options = { ...fields, timeZone: 'UTC' };
  try {
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch {
    return new Intl.DateTimeFormat('en', options).format(date);
  }
}

function projectedLabel(
  event: PrideDateEvent,
  locale: string,
  expected: ExpectedMonthLabel,
): string {
  if (Number.isNaN(new Date(event.start_date).getTime())) return '';
  let month: string;
  try {
    month = formatExpectedMonth(event.start_date, locale);
  } catch {
    month = formatExpectedMonth(event.start_date, 'en');
  }
  return expected(month);
}

export function prideMonthDay(event: PrideDateEvent, locale = 'en') {
  if (isPrideDateProjected(event)) return null;
  const start = calendarAnchor(event, 'start_date');
  return start
    ? {
        day: start.getUTCDate(),
        month: format(start, locale, { month: 'short' }),
      }
    : null;
}

const compact: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
const timeline: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
};
const spotlight: Intl.DateTimeFormatOptions = { ...timeline, month: 'long' };

export function prideStartLabel(
  event: PrideDateEvent,
  locale = 'en',
  expected: ExpectedMonthLabel = englishExpected,
): string {
  if (isPrideDateProjected(event)) return projectedLabel(event, locale, expected);
  const start = calendarAnchor(event, 'start_date');
  return start ? format(start, locale, compact) : '';
}

export function prideRangeLabel(
  event: PrideDateEvent,
  locale = 'en',
  expected: ExpectedMonthLabel = englishExpected,
  style: 'compact' | 'timeline' | 'spotlight' = 'compact',
): string {
  if (isPrideDateProjected(event)) return projectedLabel(event, locale, expected);
  const start = calendarAnchor(event, 'start_date');
  if (!start) return '';
  const end = calendarAnchor(event, 'end_date');
  const options = style === 'timeline' ? timeline : style === 'spotlight' ? spotlight : compact;
  if (!end || end.getTime() === start.getTime()) return format(start, locale, options);
  const shortStart = style === 'timeline' && start.getUTCFullYear() === end.getUTCFullYear();
  const separator = style === 'spotlight' ? ' — ' : ' – ';
  return `${format(start, locale, shortStart ? compact : options)}${separator}${format(end, locale, options)}`;
}
