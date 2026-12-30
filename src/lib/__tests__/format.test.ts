import { describe, it, expect } from 'vitest';
import { formatDate, formatDateTime, formatPeople, formatPeopleExact } from '../format';

describe('formatDate', () => {
  it('should format ISO date string to yyyy-MM-dd', () => {
    expect(formatDate('2024-06-15T10:30:00Z')).toBe('2024-06-15');
  });

  it('should return empty string for null', () => {
    expect(formatDate(null)).toBe('');
  });

  it('should return empty string for undefined', () => {
    expect(formatDate(undefined)).toBe('');
  });

  it('should return raw string for invalid date', () => {
    expect(formatDate('not-a-date')).toBe('not-a-date');
  });
});

describe('formatDateTime', () => {
  it('should format to yyyy-MM-dd HH:mm', () => {
    const result = formatDateTime('2024-06-15T10:30:00Z');
    expect(result).toMatch(/2024-06-15 \d{2}:\d{2}/);
  });

  it('should return empty string for null', () => {
    expect(formatDateTime(null)).toBe('');
  });

  it('should return raw string for invalid date', () => {
    expect(formatDateTime('nope')).toBe('nope');
  });
});

describe('people formatting', () => {
  it('keeps compact and exact formats distinct while switching locales', () => {
    for (let i = 0; i < 3; i++) {
      expect(formatPeople(3_400_000_000, 'en')).toBe('3.4B');
      expect(formatPeople(3_400_000_000, 'de')).toMatch(/3,4.*Mrd/);
      expect(formatPeopleExact(1_234_567, 'en')).toBe('1,234,567');
      expect(formatPeopleExact(1_234_567, 'de')).toBe('1.234.567');
    }
  });
});
