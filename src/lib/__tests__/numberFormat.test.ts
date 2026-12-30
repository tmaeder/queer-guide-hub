import { describe, expect, it, vi } from 'vitest';

async function freshCache() {
  vi.resetModules();
  return (await import('../numberFormat')).getNumberFormatter;
}

describe('number formatter cache', () => {
  it('reuses equivalent configuration without retaining the options object', async () => {
    const get = await freshCache();
    const first = get('en-US', { maximumFractionDigits: 0 });
    expect(get('en-US', { maximumFractionDigits: 0 })).toBe(first);
    expect(first.format(1.8)).toBe('2');
  });

  it('keeps locales, currency codes and precision independent', async () => {
    const get = await freshCache();
    for (const locale of ['en-US', 'de-DE', 'ar']) {
      for (const currency of ['EUR', 'USD', 'JPY']) {
        for (const maximumFractionDigits of [0, 2]) {
          const options = {
            style: 'currency' as const,
            currency,
            maximumFractionDigits,
            minimumFractionDigits: 0,
          };
          expect(get(locale, options).format(1234.56)).toBe(
            new Intl.NumberFormat(locale, options).format(1234.56),
          );
        }
      }
    }
    expect(get('en-US')).not.toBe(get('de-DE'));
    expect(get('en-US')).not.toBe(get('en-US', { notation: 'compact' }));
  });

  it('uses current option values if the caller changes its options object', async () => {
    const get = await freshCache();
    const options = { maximumFractionDigits: 0 };
    const first = get('en-US', options);
    options.maximumFractionDigits = 2;
    expect(get('en-US', options)).not.toBe(first);
    expect(get('en-US', options).format(1.25)).toBe('1.25');
  });

  it('evicts the least recently used configuration at the 64-entry bound', async () => {
    const get = await freshCache();
    const options = Array.from({ length: 65 }, (_, i) => ({
      style: 'currency' as const,
      currency: `X${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`,
    }));
    const first = get('en-US', options[0]);
    const second = get('en-US', options[1]);
    for (const option of options.slice(2, 64)) get('en-US', option);
    expect(get('en-US', options[0])).toBe(first);
    get('en-US', options[64]);
    expect(get('en-US', options[0])).toBe(first);
    expect(get('en-US', options[1])).not.toBe(second);
  });

  it('preserves native errors and leaves the cache intact after invalid input', async () => {
    const get = await freshCache();
    const valid = get('en-US');
    expect(() => get('en-US', { style: 'currency', currency: 'INVALID' })).toThrow(RangeError);
    expect(() => get('bad_locale')).toThrow(RangeError);
    expect(get('en-US')).toBe(valid);
  });
});
