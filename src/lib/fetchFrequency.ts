/**
 * A feed's fetch cadence is stored in minutes (`news_sources.fetch_frequency`)
 * but read by editors as hours and days. These helpers only change how the
 * number is shown and chosen; the stored value stays minutes.
 */

/** The choices offered for a new cadence, all inside the 30–10,080 minute bound. */
export const FETCH_FREQUENCY_PRESETS = [30, 60, 120, 180, 360, 720, 1440, 2880, 10080] as const;

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** "every 30 minutes", "every hour", "every 2 hours", "every day", "every 7 days". */
export function formatFetchFrequency(minutes: number | null | undefined): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) return 'not set';
  const m = Math.round(minutes);
  if (m % 1440 === 0) return m === 1440 ? 'every day' : `every ${plural(m / 1440, 'day')}`;
  if (m % 60 === 0) return m === 60 ? 'every hour' : `every ${plural(m / 60, 'hour')}`;
  if (m < 60) return `every ${plural(m, 'minute')}`;
  return `every ${Math.floor(m / 60)} h ${m % 60} min`;
}

/** Preset choices, plus the stored value when it is not one of them (legacy cadences). */
export function fetchFrequencyOptions(current: number | null | undefined): number[] {
  const presets: number[] = [...FETCH_FREQUENCY_PRESETS];
  if (typeof current === 'number' && current > 0 && !presets.includes(current)) {
    return [...presets, current].sort((a, b) => a - b);
  }
  return presets;
}
