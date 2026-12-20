import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { streetNumberOrder } from '../addressFormat';

// The geocoder edge function cannot import src/, so it carries a generated
// copy of the order (scripts/generate-street-number-order.mjs). This keeps the
// copy equal to what the templates say today.
const GENERATED = resolve(__dirname, '../../../supabase/functions/_shared/street-number-order.ts');

const ALL_CODES = Array.from({ length: 26 * 26 }, (_, i) =>
  String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26)),
);

function listFromFile(name: string): string[] {
  const src = readFileSync(GENERATED, 'utf8');
  const body = src.split(`export const ${name} = new Set([`)[1]?.split(']);')[0];
  if (body === undefined) throw new Error(`${name} not found in ${GENERATED}`);
  return [...body.matchAll(/'([A-Z]{2})'/g)].map((m) => m[1]);
}

describe('streetNumberOrder', () => {
  it('reads the order off the templates', () => {
    expect(streetNumberOrder('US')).toBe('number_first');
    expect(streetNumberOrder('FR')).toBe('number_first');
    expect(streetNumberOrder('CH')).toBe('number_last');
    expect(streetNumberOrder('ES')).toBe('number_last'); // "Calle de Pelayo, 18"
    expect(streetNumberOrder('HU')).toBe('number_last'); // "... 987."
    expect(streetNumberOrder('IN')).toBe('number_first'); // "987, Probe Road"
    expect(streetNumberOrder(null)).toBeNull();
    expect(streetNumberOrder('xx1')).toBeNull();
  });

  it('the generated edge-function table matches the templates', () => {
    const first = ALL_CODES.filter((c) => streetNumberOrder(c) === 'number_first');
    // positive control: an empty table would also "match" an empty probe
    expect(first.length).toBeGreaterThan(80);
    expect(listFromFile('NUMBER_FIRST_COUNTRIES')).toEqual(first);
  });
});
