import { format } from 'date-fns';
import { formatDateInZone, isValidTimezone } from '@/utils/timezone';
import {
  eventBoundCalendarDay,
  eventBoundSourcePrecision,
  isDateOnlyEvent,
} from './eventDatePrecision';

export function formatEventDate(
  startDate: string,
  endDate?: string | null,
  timezone?: string | null,
  rangeLocale?: string,
  fieldProvenance?: unknown,
) {
  const bounds = {
    start_date: startDate,
    end_date: endDate,
    timezone,
    field_provenance: fieldProvenance,
  };
  // Explicit precision may differ for each bound. Format the resulting calendar
  // labels in UTC so a date-only end never moves to the previous venue day.
  if (
    eventBoundSourcePrecision(bounds, 'start_date') ||
    eventBoundSourcePrecision(bounds, 'end_date')
  ) {
    const zone =
      timezone && isValidTimezone(timezone)
        ? timezone
        : Intl.DateTimeFormat().resolvedOptions().timeZone;
    const startDay = eventBoundCalendarDay(bounds, 'start_date', zone);
    const endDay = eventBoundCalendarDay(bounds, 'end_date', zone);
    const startIso = `${startDay}T12:00:00Z`;
    const endIso = endDay ? `${endDay}T12:00:00Z` : null;
    if (rangeLocale && endIso && endDay > startDay) {
      const rangeFormat = new Intl.DateTimeFormat(rangeLocale, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });
      return rangeFormat.formatRange(new Date(startIso), new Date(endIso));
    }
    if (endIso && endDay !== startDay) {
      return `${formatDateInZone(startIso, 'UTC', { weekday: 'short' })} - ${formatDateInZone(endIso, 'UTC', { weekday: 'short' })}`;
    }
    return formatDateInZone(startIso, 'UTC', { weekday: 'long', month: 'long' });
  }
  const calendarZone = isDateOnlyEvent(startDate, endDate) ? 'UTC' : timezone;
  if (rangeLocale && endDate) {
    const rangeFormat = new Intl.DateTimeFormat(rangeLocale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      ...(calendarZone && isValidTimezone(calendarZone) ? { timeZone: calendarZone } : {}),
    });
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (end >= start && rangeFormat.format(start) !== rangeFormat.format(end)) {
      return rangeFormat.formatRange(start, end);
    }
  }
  if (calendarZone && isValidTimezone(calendarZone)) {
    const start = formatDateInZone(startDate, calendarZone);
    const end = endDate ? formatDateInZone(endDate, calendarZone) : null;
    if (end && end !== start)
      return `${formatDateInZone(startDate, calendarZone, { weekday: 'short' })} - ${formatDateInZone(endDate!, calendarZone, { weekday: 'short' })}`;
    return formatDateInZone(startDate, calendarZone, { weekday: 'long', month: 'long' });
  }
  const start = new Date(startDate);
  const end = endDate ? new Date(endDate) : null;
  if (end && format(start, 'yyyy-MM-dd') !== format(end, 'yyyy-MM-dd')) {
    return `${format(start, 'EEE, MMM d')} - ${format(end, 'EEE, MMM d, yyyy')}`;
  }
  return format(start, 'EEEE, MMMM d, yyyy');
}
