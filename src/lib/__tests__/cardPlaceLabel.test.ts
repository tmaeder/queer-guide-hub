import { describe, it, expect } from 'vitest';
import { cardPlaceLabel } from '../cardPlaceLabel';

describe('cardPlaceLabel', () => {
  it.each([
    ['Berlin', 'Berlin', 'DE', 'en', 'Berlin, Germany'],
    ['Berlin', 'Berlin', 'DE', 'de', 'Berlin, Deutschland'],
    ['Berlin', 'Germany', 'DE', 'de', 'Berlin, Deutschland'],
    ['Berlin', null, 'Germany', 'de', 'Berlin, Deutschland'],
    ['São Paulo', 'Sao Paulo', 'BR', 'en', 'São Paulo, Brazil'],
    ['Munich', 'Bavaria', 'DE', 'en', 'Munich, Bavaria'],
    ['Atlanta', 'Georgia', 'US', 'en', 'Atlanta, Georgia'],
    ['Singapore', 'Singapore', 'SG', 'en', 'Singapore'],
    ['Hong Kong', 'Hong Kong', 'HK', 'en', 'Hong Kong'],
    ['Luxembourg', 'Luxembourg', 'LU', 'de', 'Luxembourg'],
    ['Mexico City', 'Mexico City', 'MX', 'en', 'Mexico City, Mexico'],
    ['X', null, 'Y', 'en', 'X, Y'],
    ['Berlin', 'Berlin', null, 'en', 'Berlin'],
    [null, null, 'DE', 'en', 'Germany'],
    [null, null, null, 'en', ''],
  ])('%s / %s / %s (%s) -> %s', (city, state, country, locale, expected) => {
    expect(cardPlaceLabel({ city, state, country }, locale)).toBe(expected);
  });
});
