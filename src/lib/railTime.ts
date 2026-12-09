/**
 * Rail timestamp, scaled to age: the time today, the weekday this week, the
 * date this year, the full date before that. The exact time is in `title`.
 */
export function railTime(date: Date, now: Date, locale?: string): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // Rounding absorbs the 23/25-hour days around a DST change.
  const daysAgo = Math.round((day(now) - day(date)) / 86_400_000);
  const options: Intl.DateTimeFormatOptions =
    daysAgo <= 0
      ? { hour: 'numeric', minute: '2-digit' }
      : daysAgo < 7
        ? { weekday: 'short' }
        : date.getFullYear() === now.getFullYear()
          ? { month: 'short', day: 'numeric' }
          : { year: 'numeric', month: 'short', day: 'numeric' };
  return new Intl.DateTimeFormat(locale, options).format(date);
}
