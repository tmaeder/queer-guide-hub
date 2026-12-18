import { describe, expect, it } from 'vitest';
import {
  formatAddressInline,
  formatAddressLines,
  formatStreetLine,
  hasStructuredAddress,
} from '../addressFormat';

describe('formatAddressLines — country layouts', () => {
  it('puts the number after the street and the postcode before the city in Switzerland', () => {
    expect(
      formatAddressLines({
        street: 'Konradstrasse',
        houseNumber: '1',
        postalCode: '8005',
        city: 'Zürich',
        state: 'Zürich',
        countryCode: 'CH',
      }),
    ).toEqual(['Konradstrasse 1', '8005 Zürich']);
  });

  it('puts the number first and the state code after the city in the US', () => {
    expect(
      formatAddressLines({
        street: 'Santa Fe Drive',
        houseNumber: '475',
        postalCode: '80204',
        city: 'Denver',
        state: 'Colorado',
        countryCode: 'US',
      }),
    ).toEqual(['475 Santa Fe Drive', 'Denver, CO 80204']);
  });

  it('puts the number first and the postcode before the city in France', () => {
    expect(
      formatAddressLines({
        street: 'Rue des Archives',
        houseNumber: '12',
        postalCode: '75004',
        city: 'Paris',
        countryCode: 'FR',
      }),
    ).toEqual(['12 Rue des Archives', '75004 Paris']);
  });

  it('prints the UK postcode on its own line and drops the nation', () => {
    expect(
      formatAddressLines({
        street: 'Old Compton Street',
        houseNumber: '52',
        postalCode: 'W1D 4UD',
        city: 'London',
        state: 'England',
        countryCode: 'gb',
      }),
    ).toEqual(['52 Old Compton Street', 'London', 'W1D 4UD']);
  });

  it('never prints the country, the page already names it', () => {
    const lines = formatAddressLines({
      street: 'Mehringdamm',
      houseNumber: '61',
      postalCode: '10961',
      city: 'Berlin',
      countryCode: 'DE',
    });
    expect(lines).toEqual(['Mehringdamm 61', '10961 Berlin']);
  });

  it('puts the supplement on its own line under the street', () => {
    expect(
      formatAddressLines({
        street: 'Mehringdamm',
        houseNumber: '61',
        addressExtra: 'Hinterhaus, 2. OG',
        postalCode: '10961',
        city: 'Berlin',
        countryCode: 'DE',
      }),
    ).toEqual(['Mehringdamm 61', 'Hinterhaus, 2. OG', '10961 Berlin']);
  });

  it('prints a street without a number', () => {
    expect(
      formatAddressLines({
        street: 'Mehringdamm',
        postalCode: '10961',
        city: 'Berlin',
        countryCode: 'DE',
      }),
    ).toEqual(['Mehringdamm', '10961 Berlin']);
  });

  it('still formats when the country code is missing or invalid', () => {
    const lines = formatAddressLines({
      street: 'Main Street',
      houseNumber: '5',
      city: 'Springfield',
      countryCode: 'X',
    });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join(' ')).toContain('Main Street');
    expect(lines.join(' ')).toContain('Springfield');
  });
});

describe('formatAddressLines — free-text fallback', () => {
  it('shows the stored text when there is no structured street', () => {
    expect(
      formatAddressLines({ address: 'Konradstrasse 1', postalCode: '8005', city: 'Zürich' }),
    ).toEqual(['Konradstrasse 1, 8005']);
  });

  it('does not repeat a postcode the text already carries', () => {
    expect(
      formatAddressLines({ address: '123 Ave A, New York, NY 10009', postalCode: '10009' }),
    ).toEqual(['123 Ave A, New York, NY 10009']);
  });

  it('treats a blank street as unstructured', () => {
    expect(hasStructuredAddress({ street: '   ', address: 'Somewhere 1' })).toBe(false);
    expect(formatAddressLines({ street: '   ', address: 'Somewhere 1' })).toEqual(['Somewhere 1']);
  });

  it('returns nothing when there is no address at all', () => {
    expect(formatAddressLines({ city: 'Berlin', countryCode: 'DE' })).toEqual([]);
  });

  it('prefers the structured parts over the free text', () => {
    expect(
      formatAddressInline({
        street: 'Konradstrasse',
        houseNumber: '1',
        postalCode: '8005',
        city: 'Zürich',
        countryCode: 'CH',
        address: 'konradstr. 1 zurich',
      }),
    ).toBe('Konradstrasse 1, 8005 Zürich');
  });
});

describe('formatStreetLine', () => {
  it('orders number and street per country', () => {
    expect(formatStreetLine({ street: 'Konradstrasse', houseNumber: '1', countryCode: 'CH' })).toBe(
      'Konradstrasse 1',
    );
    expect(formatStreetLine({ street: '14th St NW', houseNumber: '1410', countryCode: 'US' })).toBe(
      '1410 14th St NW',
    );
  });

  it('appends the supplement', () => {
    expect(
      formatStreetLine({
        street: 'Mehringdamm',
        houseNumber: '61',
        addressExtra: 'Hinterhaus',
        countryCode: 'DE',
      }),
    ).toBe('Mehringdamm 61, Hinterhaus');
  });

  it('falls back to the free text', () => {
    expect(formatStreetLine({ address: 'Konradstrasse 1' })).toBe('Konradstrasse 1');
    expect(formatStreetLine({})).toBeUndefined();
  });
});
