import { describe, expect, it } from 'vitest';
import { localizedLocation, type CityNameRow } from '../localizedLocation';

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

describe('localizedLocation shows neither state nor street', () => {
  const elmshorn: CityNameRow = {
    name: 'Elmshorn',
    name_local: 'Elmshorn',
    name_i18n: { de: 'Elmshorn' },
    countries: { code: 'DE' },
  };

  it('drops the state', () => {
    for (const rows of [[], [elmshorn]]) {
      expect(localizedLocation('Elmshorn, Schleswig-Holstein, Deutschland', 'de', rows)).toBe(
        'Elmshorn, Deutschland',
      );
    }
    for (const stored of [
      'Elmshorn, Kreis Pinneberg, Schleswig-Holstein, Deutschland',
      '5, Hauptstrasse, Elmshorn, Kreis Pinneberg, Schleswig-Holstein, 25335, Germany',
    ]) {
      expect(localizedLocation(stored, 'de', [elmshorn])).toBe('Elmshorn, Deutschland');
      // City not known (yet): the country alone, never a street or a state.
      expect(localizedLocation(stored, 'de', [])).toBe('Deutschland');
    }
  });

  it('drops the street of an address', () => {
    expect(localizedLocation(ADDRESS, 'de', [])).toBe('Schweiz');
    expect(localizedLocation('Musterstrasse, 8005, Zurich, Switzerland', 'de', [])).toBe(
      'Zurich, Schweiz',
    );
  });
});
