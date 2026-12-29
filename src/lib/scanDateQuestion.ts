// Turns the submitter's answers about missing date parts into the event's
// start and end. The scanner never guesses: a flyer without a year was once
// suggested as 2024. See supabase/functions/_shared/scan-event-date.ts.

import type { FlyerScanItem } from '@/hooks/useFlyerScan';
import {
  applyDate,
  type DateQuestion,
  type MissingDatePart,
} from '../../supabase/functions/_shared/scan-event-date';

export interface DateAnswer {
  /** YYYY-MM-DD */
  date?: string;
  /** HH:MM, or null when the submitter does not know it. */
  time?: string | null;
}

const NOTHING_KNOWN: DateQuestion = {
  missing: ['date', 'time'],
  month_day: null,
  time: null,
  end: null,
  occurrences: [],
  weekday: null,
};

const startValue = (item: FlyerScanItem): string => {
  const f = item.fields.start_date;
  return typeof f?.value === 'string' && f.confidence >= 0.1 ? f.value.trim() : '';
};

/** What has to be asked, or null. An item turned into an event has no date yet. */
export function questionFor(item: FlyerScanItem): DateQuestion | null {
  return item.date_question ?? (startValue(item) ? null : NOTHING_KNOWN);
}

/** The edits with the answered start (and the end that follows from it) filled in. */
export function dateEdits(
  item: FlyerScanItem,
  edits: Record<string, string>,
  answer: DateAnswer,
): Record<string, string> {
  const q = questionFor(item);
  if (!q) return edits;
  const own = edits.start_date;
  const date = own === undefined ? (answer.date ?? startValue(item)) : own;
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/.exec(date);
  if (!m) return edits;
  // The printed end belongs to the printed day, not to a day typed instead.
  const end = own !== undefined && m[1].slice(5) !== q.month_day ? null : q.end;
  const time = m[2] ?? q.time ?? answer.time ?? null;
  const settled = applyDate({ ...q, end, time }, m[1]);
  return {
    ...(settled.end ? { end_date: settled.end } : {}),
    ...edits,
    start_date: settled.start,
  };
}

/** The parts still unanswered; the item cannot be submitted until this is empty. */
export function openDateParts(
  item: FlyerScanItem,
  edits: Record<string, string>,
  answer: DateAnswer,
): MissingDatePart[] {
  const q = questionFor(item);
  const start = dateEdits(item, edits, answer).start_date ?? startValue(item);
  const hasDate = /^\d{4}-\d{2}-\d{2}/.test(start);
  const hasTime = /[T ]\d{2}:\d{2}/.test(start);
  const open: MissingDatePart[] = [];
  if (!hasDate) open.push(q?.missing.includes('year') ? 'year' : 'date');
  if (q?.missing.includes('time') && !hasTime && answer.time === undefined) open.push('time');
  return open;
}

/** `date` in another year, or null when it does not exist (29 February). */
export function dateInYear(year: string, monthDay: string): string | null {
  if (!/^20\d{2}$/.test(year)) return null;
  const t = new Date(`${year}-${monthDay}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(5, 10) === monthDay
    ? `${year}-${monthDay}`
    : null;
}

/** Same window as the scanner's sameNightDuplicates: 36 hours. */
export function sameNight(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  return Math.abs(Date.parse(a) - Date.parse(b)) <= 36 * 3_600_000;
}
