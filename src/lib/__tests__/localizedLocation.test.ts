import { describe, expect, it } from 'vitest';
import { localizedLocation, type CityNameRow } from '../localizedLocation';
import { shortLocation } from '../shortLocation';

const zurich: CityNameRow = {
  name: 'Zurich',
  name_local: 'Zürich',
  name_i18n: { de: 'Zürich', it: 'Zurigo' },
  countries: { code: 'CH' },
};
const zurichUs: CityNameRow = {
  name: 'Zurich',
  name_local: null,
  name_i18n: { de: 'Wrong row' },
  countries: { code: 'US' },
};
const cities = [zurichUs, zurich];
const ADDRESS =
  '59, Musterstrasse, Gewerbeschule, Industriequartier, Zurich, District Zurich, Zurich, 8031, Switzerland';

describe('localizedLocation', () => {
  it('gives one spelling for a place stored in different languages', () => {
    for (const stored of [ADDRESS, 'Zürich, Schweiz', 'Zurigo, Svizzera']) {
      expect(localizedLocation(stored, 'de', cities)).toBe('Zürich, Schweiz');
      expect(localizedLocation(stored, 'en', cities)).toBe('Zurich, Switzerland');
    }
  });

  it('translates the country and keeps the stored city when the city is unknown', () => {
    expect(localizedLocation('Zürich, Schweiz', 'en', [])).toBe('Zürich, Switzerland');
  });

  it('translates a location that is only a country', () => {
    expect(localizedLocation('Germany', 'de', [])).toBe('Deutschland');
  });

  it('leaves free text alone', () => {
    expect(localizedLocation('somewhere nice', 'de', cities)).toBe('somewhere nice');
    expect(localizedLocation(null, 'de', cities)).toBe('');
  });
});

describe('shortLocation', () => {
  it('names the town, not the state, for "town, state, country"', () => {
    expect(shortLocation('Elmshorn, Schleswig-Holstein, Deutschland')).toBe(
      'Elmshorn, Deutschland',
    );
  });

  it('never shows the street of an address', () => {
    expect(shortLocation(ADDRESS)).toBe('Zurich, Switzerland');
    expect(shortLocation('Musterstrasse, 8005, Zurich, Switzerland')).toBe('Zurich, Switzerland');
  });
});
