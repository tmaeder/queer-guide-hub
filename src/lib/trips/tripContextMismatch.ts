import type { TripEntityRef } from '@/lib/trips/tripCaptureIntent';

interface TripContext {
  title: string;
  start_date: string | null;
  end_date: string | null;
  primary_country_id: string | null;
  primary_city_name: string | null;
}

export interface TripMismatch {
  dates: boolean;
  place: boolean;
}

const day = (iso: string) => iso.slice(0, 10);

/**
 * Whether the active trip plainly does not fit the thing being added: a
 * different country, or dates that do not overlap the trip's. Unknown on
 * either side is not a mismatch — only a stated disagreement is.
 */
export function tripContextMismatch(trip: TripContext, entity: TripEntityRef): TripMismatch | null {
  const place = Boolean(
    entity.country_id && trip.primary_country_id && entity.country_id !== trip.primary_country_id,
  );
  let dates = false;
  if (entity.start_date && trip.start_date) {
    const eStart = day(entity.start_date);
    const eEnd = day(entity.end_date ?? entity.start_date);
    const tStart = day(trip.start_date);
    const tEnd = day(trip.end_date ?? trip.start_date);
    dates = eEnd < tStart || eStart > tEnd;
  }
  return place || dates ? { place, dates } : null;
}

function monthYear(iso: string, locale: string): string {
  // Date-only strings parse as UTC midnight; format in UTC so the month holds.
  const d = new Date(iso.length <= 10 ? `${iso}T00:00:00Z` : iso);
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

/** "Mar 2027" or "Mar – Apr 2027"-style label for a date span. */
export function spanLabel(start: string, end: string | null | undefined, locale: string): string {
  const a = monthYear(start, locale);
  const b = end ? monthYear(end, locale) : a;
  return a === b ? a : `${a} – ${b}`;
}

type T = (key: string, fallback: string, values?: Record<string, string>) => string;

/**
 * One sentence that says why the active trip does not fit, e.g.
 * "Your trip “Sydney 2027” is Mar 2027 in Sydney — this is Jan 2031 in Florida."
 */
export function mismatchMessage(
  t: T,
  trip: TripContext,
  entity: TripEntityRef,
  mismatch: TripMismatch,
  locale: string,
): string {
  const values = {
    trip: trip.title,
    tripDates:
      trip.start_date && mismatch.dates ? spanLabel(trip.start_date, trip.end_date, locale) : '',
    entityDates:
      entity.start_date && mismatch.dates
        ? spanLabel(entity.start_date, entity.end_date, locale)
        : '',
    tripPlace: trip.primary_city_name ?? '',
    entityPlace: entity.place_label ?? '',
  };
  const named = mismatch.place && values.tripPlace && values.entityPlace;
  if (mismatch.dates && named)
    return t(
      'trips.capture.mismatchBoth',
      'Your trip “{{trip}}” is {{tripDates}} in {{tripPlace}} — this is {{entityDates}} in {{entityPlace}}.',
      values,
    );
  if (mismatch.dates)
    return t(
      'trips.capture.mismatchDates',
      'Your trip “{{trip}}” is {{tripDates}} — this is {{entityDates}}.',
      values,
    );
  if (named)
    return t(
      'trips.capture.mismatchPlace',
      'Your trip “{{trip}}” is in {{tripPlace}} — this is in {{entityPlace}}.',
      values,
    );
  return t(
    'trips.capture.mismatchCountry',
    'Your trip “{{trip}}” is in a different country.',
    values,
  );
}
