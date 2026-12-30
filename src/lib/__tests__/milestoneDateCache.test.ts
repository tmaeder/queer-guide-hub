import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const NativeDateTimeFormat = Intl.DateTimeFormat;
beforeEach(() => vi.resetModules());
afterEach(() => vi.restoreAllMocks());

function observeFormatters() {
  return vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (locale, options) {
    return new NativeDateTimeFormat(locale, options);
  });
}

describe('milestone date formatter reuse', () => {
  it('reuses formatters across rows and range endpoints while separating locale and precision', async () => {
    const construct = observeFormatters();
    const { formatMilestoneDate } = await import('../milestoneDate');
    for (let i = 0; i < 10; i++) {
      expect(formatMilestoneDate('1969-06-28', 'day', 'en', '1969-07-03')).toBe(
        'June 28, 1969–July 3, 1969',
      );
    }
    expect(construct).toHaveBeenCalledTimes(1);
    expect(formatMilestoneDate('1969-06-28', 'month', 'en')).toBe('June 1969');
    expect(formatMilestoneDate('1969-06-28', 'day', 'de')).toBe('28. Juni 1969');
    expect(construct).toHaveBeenCalledTimes(3);
    expect(construct.mock.calls.every(([, options]) => options?.timeZone === 'UTC')).toBe(true);
  });

  it('does not allocate formatters for year precision or invalid dates', async () => {
    const construct = observeFormatters();
    const { formatMilestoneDate } = await import('../milestoneDate');
    expect(formatMilestoneDate('1969-01-01', 'year', 'en')).toBe('1969');
    expect(formatMilestoneDate('1969-99-99', 'day', 'en')).toBe('1969');
    expect(construct).not.toHaveBeenCalled();
  });

  it('bounds the cache and retains frequently used locales', async () => {
    const construct = observeFormatters();
    const { formatMilestoneDate } = await import('../milestoneDate');
    const format = (locale: string) => formatMilestoneDate('1969-06-28', 'day', locale);
    format('en');
    format('de');
    for (let i = 0; i < 40; i++) {
      format(`en-US-x-cache-${i}`);
      format('en');
    }
    expect(construct).toHaveBeenCalledTimes(42);
    format('en');
    expect(construct).toHaveBeenCalledTimes(42);
    format('de'); // Least recently used entry was evicted.
    expect(construct).toHaveBeenCalledTimes(43);
  });

  it('preserves invalid-locale errors without caching failures or evicting useful entries', async () => {
    const construct = observeFormatters();
    const { formatMilestoneDate } = await import('../milestoneDate');
    for (let i = 0; i < 32; i++) formatMilestoneDate('1969-06-28', 'day', `en-US-x-cache-${i}`);
    for (let i = 0; i < 2; i++) {
      expect(() => formatMilestoneDate('1969-06-28', 'day', 'invalid_locale')).toThrow(RangeError);
    }
    expect(construct).toHaveBeenCalledTimes(34);
    formatMilestoneDate('1969-06-28', 'day', 'en-US-x-cache-0');
    expect(construct).toHaveBeenCalledTimes(34);
  });
});
