import { describe, expect, it } from 'vitest';

import { MAX_CONFIDENCE, despace, levenshtein, orderPair, scorePair } from '../../../scripts/lib/typesense-dedup.mjs';

const doc = (over: Record<string, unknown>) => ({
  entityId: 'a0000000-0000-0000-0000-000000000001',
  type: 'venue',
  title: 'Café Berlin Bar',
  city: 'Berlin',
  _geoloc: { lat: 52.5, lng: 13.4 },
  ...over,
});
const b = (over: Record<string, unknown> = {}) =>
  doc({ entityId: 'b0000000-0000-0000-0000-000000000002', _geoloc: { lat: 52.5005, lng: 13.4 }, ...over });

describe('typesense dedup scoring', () => {
  it('despace mirrors dedup_despace', () => {
    expect(despace('Café-Berlin  Bar!')).toBe('cafeberlinbar');
    expect(levenshtein('kitten', 'sitting')).toBe(3);
  });

  it('scores an exact despaced name nearby as the strongest review candidate', () => {
    expect(scorePair(doc({}), b({ title: 'Cafe Berlin-Bar' }))).toEqual({ arm: 'despace', confidence: 0.85, distance_m: 56 });
  });

  it('accepts a one-edit typo on a long name, at lower confidence', () => {
    expect(scorePair(doc({ title: 'Silverado Bar' }), b({ title: 'Silverrado Bar' }))?.arm).toBe('typo');
  });

  it('refuses: other city, far apart, short generic name, same entity, other type, two edits', () => {
    expect(scorePair(doc({}), b({ city: 'Hamburg' }))).toBeNull();
    expect(scorePair(doc({}), b({ _geoloc: { lat: 52.52, lng: 13.4 } }))).toBeNull();
    expect(scorePair(doc({ title: 'Bar' }), b({ title: 'Bar' }))).toBeNull();
    expect(scorePair(doc({}), doc({}))).toBeNull();
    expect(scorePair(doc({}), b({ type: 'hotel' }))).toBeNull();
    expect(scorePair(doc({ title: 'Silverado Bar' }), b({ title: 'Silverrrado Bar' }))).toBeNull();
    // Numbered branches seen in the 2026-12-20 full dry run.
    expect(scorePair(doc({ title: 'Parrots Pub' }), b({ title: 'Parrots Pub 2' }))).toBeNull();
    expect(scorePair(doc({ title: 'Principe Real' }), b({ title: 'Principe Real 1' }))).toBeNull();
  });

  it('a shared placeholder point (0 m) is not treated as proximity', () => {
    expect(scorePair(doc({}), b({ _geoloc: { lat: 52.5, lng: 13.4 } }))?.confidence).toBe(0.75);
  });

  it('never reaches the 0.95 auto-approve bar and orders pairs stably', () => {
    expect(MAX_CONFIDENCE).toBeLessThan(0.95);
    const [x, y] = [doc({}), b()];
    expect(orderPair(y, x)).toEqual(orderPair(x, y));
  });
});
