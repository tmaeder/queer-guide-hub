import { describe, expect, it } from 'vitest';
import { parseAddress, type ParseInput } from '../addressParse';

const ok = (input: ParseInput) => {
  const r = parseAddress(input);
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  return { street: r.street, houseNumber: r.houseNumber, addressExtra: r.addressExtra };
};
const reason = (input: ParseInput) => {
  const r = parseAddress(input);
  return r.ok ? 'parsed' : r.reason;
};

describe('parseAddress — number after the street', () => {
  it('splits a German/Swiss street line', () => {
    expect(ok({ address: 'Konradstrasse 1', countryCode: 'CH' })).toEqual({
      street: 'Konradstrasse',
      houseNumber: '1',
      addressExtra: null,
    });
    expect(ok({ address: 'Mehringdamm 61', countryCode: 'DE' }).houseNumber).toBe('61');
  });

  it('accepts letters and ranges in the number', () => {
    expect(ok({ address: 'Schönhauser Allee 36a', countryCode: 'DE' }).houseNumber).toBe('36a');
    expect(ok({ address: 'Kurfürstenstraße 12-14', countryCode: 'DE' }).houseNumber).toBe('12-14');
  });

  it('drops the city and postcode the row already carries', () => {
    expect(
      ok({
        address: 'Mehringdamm 61, 10961 Berlin',
        countryCode: 'DE',
        postalCode: '10961',
        city: 'Berlin',
      }),
    ).toEqual({ street: 'Mehringdamm', houseNumber: '61', addressExtra: null });
  });

  it('keeps a supplement segment', () => {
    expect(
      ok({ address: 'Mehringdamm 61, Hinterhaus, 10961 Berlin', countryCode: 'DE', city: 'Berlin' })
        .addressExtra,
    ).toBe('Hinterhaus');
  });

  it('joins a Spanish "street, number"', () => {
    expect(
      ok({
        address: 'Calle de Pelayo, 18, 28004 Madrid',
        countryCode: 'ES',
        city: 'Madrid',
        postalCode: '28004',
      }),
    ).toEqual({ street: 'Calle de Pelayo', houseNumber: '18', addressExtra: null });
  });
});

describe('parseAddress — number before the street', () => {
  it('splits a US street line with the state code and ZIP in the tail', () => {
    expect(
      ok({
        address: '475 Santa Fe Drive, Denver, CO 80204',
        countryCode: 'US',
        city: 'Denver',
        state: 'Colorado',
        postalCode: '80204',
      }),
    ).toEqual({ street: 'Santa Fe Drive', houseNumber: '475', addressExtra: null });
  });

  it('moves a US suite to the supplement', () => {
    expect(ok({ address: '1410 14th St NW Suite 4', countryCode: 'US' })).toEqual({
      street: '14th St NW',
      houseNumber: '1410',
      addressExtra: 'Suite 4',
    });
  });

  it('handles a leading flat segment and French bis', () => {
    expect(ok({ address: 'Flat 2, 10 Old Compton Street', countryCode: 'GB' })).toEqual({
      street: 'Old Compton Street',
      houseNumber: '10',
      addressExtra: 'Flat 2',
    });
    expect(ok({ address: '12 bis rue des Archives', countryCode: 'FR' }).houseNumber).toBe(
      '12 bis',
    );
  });
});

describe('parseAddress — refusals', () => {
  it('refuses a country with no known order', () => {
    expect(reason({ address: '2-14-6 Shinjuku', countryCode: 'JP' })).toBe('no_country_rule');
    expect(reason({ address: 'Konradstrasse 1', countryCode: null })).toBe('no_country_rule');
  });

  it('refuses a street without a number', () => {
    expect(reason({ address: 'Castro District', countryCode: 'US' })).toBe('no_house_number');
    expect(reason({ address: 'Mehringdamm', countryCode: 'DE' })).toBe('no_house_number');
  });

  it('refuses a segment it cannot place', () => {
    expect(
      reason({
        address: 'Mehringdamm 61, Kreuzberg, 10961 Berlin',
        countryCode: 'DE',
        city: 'Berlin',
      }),
    ).toBe('unplaced_segment');
  });

  it('refuses a postcode that disagrees with the row', () => {
    expect(
      reason({
        address: 'Mehringdamm 61, 10999 Berlin',
        countryCode: 'DE',
        postalCode: '10961',
        city: 'Berlin',
      }),
    ).toBe('postcode_conflict');
  });

  it('refuses links and markup', () => {
    expect(reason({ address: 'https://example.com', countryCode: 'DE' })).toBe(
      'unsupported_characters',
    );
  });

  it('refuses a "street" that is only the city', () => {
    expect(reason({ address: 'Berlin 61', countryCode: 'DE', city: 'Berlin' })).toBe(
      'street_not_a_name',
    );
  });

  it('refuses a number-first line in a number-last country', () => {
    expect(reason({ address: '61 Mehringdamm', countryCode: 'DE' })).toBe('no_house_number');
  });
});
