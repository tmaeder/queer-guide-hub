// Precision-aware date formatting for milestones. `date` is always a full
// YYYY-MM-DD (year precision stores Jan 1); `precision` says how much is real.

import type { MilestoneDatePrecision } from '@/types/milestone';

// Timeline rows share immutable formatters. Bound uncommon locale combinations
// while keeping the two precision formats used by the current language hot.
const MAX_FORMATTERS = 32;
const formatters = new Map<string, Intl.DateTimeFormat>();

function getFormatter(locale: string, precision: 'month' | 'day'): Intl.DateTimeFormat {
  const key = JSON.stringify([locale, precision]);
  const cached = formatters.get(key);
  if (cached) {
    formatters.delete(key);
    formatters.set(key, cached);
    return cached;
  }
  // Invalid locales still throw without evicting a valid cached formatter.
  const formatter = new Intl.DateTimeFormat(locale, {
    ...(precision === 'day' ? { day: 'numeric' as const } : {}),
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  if (formatters.size >= MAX_FORMATTERS) {
    const oldest = formatters.keys().next().value;
    if (oldest !== undefined) formatters.delete(oldest);
  }
  formatters.set(key, formatter);
  return formatter;
}

function formatOne(iso: string, precision: MilestoneDatePrecision, locale: string): string {
  const year = iso.slice(0, 4);
  if (precision === 'year') return year;
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return year;
  return getFormatter(locale, precision === 'month' ? 'month' : 'day').format(d);
}

export function formatMilestoneDate(
  date: string,
  precision: MilestoneDatePrecision,
  locale: string,
  dateEnd?: string | null,
  dateEndPrecision?: MilestoneDatePrecision | null,
): string {
  const start = formatOne(date, precision, locale);
  if (!dateEnd) return start;
  const end = formatOne(dateEnd, dateEndPrecision ?? precision, locale);
  if (end === start) return start;
  // Year-only ranges collapse to "1933–1945"; mixed precisions just join.
  return `${start}–${end}`;
}

export function milestoneYear(date: string): number {
  return Number(date.slice(0, 4));
}

export function milestoneDecade(date: string): number {
  return Math.floor(milestoneYear(date) / 10) * 10;
}
