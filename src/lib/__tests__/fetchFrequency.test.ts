import { describe, it, expect } from 'vitest';
import { fetchFrequencyOptions, formatFetchFrequency } from '../fetchFrequency';

describe('formatFetchFrequency', () => {
  it.each([
    [30, 'every 30 minutes'],
    [1, 'every 1 minute'],
    [60, 'every hour'],
    [120, 'every 2 hours'],
    [90, 'every 1 h 30 min'],
    [1440, 'every day'],
    [2880, 'every 2 days'],
    [10080, 'every 7 days'],
  ])('%i minutes reads "%s"', (minutes, label) => {
    expect(formatFetchFrequency(minutes)).toBe(label);
  });

  it('does not invent a cadence for a missing value', () => {
    expect(formatFetchFrequency(null)).toBe('not set');
    expect(formatFetchFrequency(0)).toBe('not set');
  });
});

describe('fetchFrequencyOptions', () => {
  it('offers only the presets when the stored value is one', () => {
    expect(fetchFrequencyOptions(120)).not.toContain(45);
    expect(fetchFrequencyOptions(120)).toContain(120);
  });

  // A legacy cadence (outside the presets, or outside 30–10,080) must stay
  // selectable, or opening and saving the form would silently change it.
  it('keeps a legacy stored value selectable, in order', () => {
    const opts = fetchFrequencyOptions(15);
    expect(opts[0]).toBe(15);
    expect(fetchFrequencyOptions(45)).toContain(45);
  });
});
