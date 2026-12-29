/**
 * Recurrence rules in the reader's language. `describeRecurrence` in
 * ./recurrence.ts stays English because its result is stored with the
 * submission; this is what the page shows.
 */
import type { TFunction } from 'i18next';
import { WEEKDAY_CODES, type CanonicalRecurrence } from './recurrence';

const ORDINAL_KEYS: Record<number, string> = {
  1: 'first',
  2: 'second',
  3: 'third',
  4: 'fourth',
  [-1]: 'last',
};

export function ordinalKey(pos: number): string {
  return `submission.recurrence.ordinals.${ORDINAL_KEYS[pos] ?? 'first'}`;
}

/** Weekday name for an RFC-5545 code ('MO'), in the given language. */
export function weekdayName(
  code: string,
  lang: string | undefined,
  style: 'short' | 'long',
): string {
  const index = (WEEKDAY_CODES as readonly string[]).indexOf(code);
  if (index < 0) return code;
  // 2024-01-01 was a Monday.
  return new Intl.DateTimeFormat(lang || 'en', { weekday: style, timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, 0, 1 + index)),
  );
}

export function recurrenceText(rule: CanonicalRecurrence, t: TFunction, lang?: string): string {
  let summary: string;
  if (rule.freq === 'DAILY') {
    summary = t('submission.recurrence.daily');
  } else if (rule.freq === 'WEEKLY') {
    const base = t(
      rule.interval === 2 ? 'submission.recurrence.biweekly' : 'submission.recurrence.weekly',
    );
    const days = (rule.byDay ?? []).map((d) => weekdayName(d, lang, 'short')).join(', ');
    summary = days ? t('submission.recurrence.onDays', { base, days }) : base;
  } else if (rule.bySetPos && rule.byDay?.length === 1) {
    summary = t('submission.recurrence.monthlyOn', {
      ordinal: t(ordinalKey(rule.bySetPos)),
      weekday: weekdayName(rule.byDay[0], lang, 'long'),
    });
  } else {
    summary = t('submission.recurrence.monthly');
  }
  if (!rule.until) return summary;
  return t('submission.recurrence.until', {
    summary,
    date: new Date(rule.until).toLocaleDateString(lang || 'en'),
  });
}
