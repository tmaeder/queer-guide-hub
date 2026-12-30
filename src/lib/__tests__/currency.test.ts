import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  formatCurrency,
  formatCents,
  getCurrencySymbol,
  isZeroDecimal,
  ZERO_DECIMAL_CURRENCIES,
} from '../currency';

describe('currency', () => {
  it('formatCurrency formats USD', () => {
    expect(formatCurrency(10, 'USD')).toMatch(/10/);
  });
  it('formatCurrency handles null currency', () => {
    expect(typeof formatCurrency(5, null)).toBe('string');
  });
  it('formatCents divides by 100 for non-zero-decimal', () => {
    expect(formatCents(1000, 'USD')).toMatch(/10/);
  });
  it('formatCents does not divide for JPY', () => {
    const s = formatCents(1000, 'JPY');
    expect(s).toMatch(/1[,.]?000/);
  });
  it('getCurrencySymbol returns a string', () => {
    expect(typeof getCurrencySymbol('USD')).toBe('string');
  });
  it('resolves common symbols without initializing Intl and retains the currency fallback', () => {
    const formatter = vi.spyOn(Intl, 'NumberFormat');
    try {
      expect(getCurrencySymbol('usd')).toBe('$');
      expect(formatter).not.toHaveBeenCalled();
      expect(getCurrencySymbol('EUR')).toBe('€');
      expect(getCurrencySymbol('CHF')).toBe('CHF');
      expect(formatter).not.toHaveBeenCalled();
      expect(typeof getCurrencySymbol('ZAR')).toBe('string');
      expect(formatter).toHaveBeenCalled();
    } finally {
      formatter.mockRestore();
    }
  });
  it('isZeroDecimal true for JPY false for USD', () => {
    expect(isZeroDecimal('JPY')).toBe(true);
    expect(isZeroDecimal('USD')).toBe(false);
  });
  it('ZERO_DECIMAL_CURRENCIES includes JPY', () => {
    expect(ZERO_DECIMAL_CURRENCIES.has('JPY')).toBe(true);
  });
});

describe('currency formatter compatibility', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('preserves whole-unit rounding and zero-decimal currency handling', () => {
    vi.stubGlobal('navigator', { language: 'en-US' });
    expect(formatCurrency(1.55, 'usd')).toBe('$2');
    expect(formatCents(155, 'USD')).toBe('$2');
    expect(formatCents(155, 'JPY')).toBe('¥155');
    expect(getCurrencySymbol('usd')).toBe('$');
    expect(getCurrencySymbol('eur')).toBe('€');
    expect(getCurrencySymbol('INVALID')).toBe('INVALID');
    expect(() => formatCurrency(5, 'INVALID')).toThrow(RangeError);
  });
});
