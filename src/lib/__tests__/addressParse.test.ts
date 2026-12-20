import { describe, expect, it } from 'vitest';
import { classifyNonAddress, parseAddress, type ParseInput } from '../addressParse';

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
    expect(reason({ address: 'Castro Street', countryCode: 'US' })).toBe('no_house_number');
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

describe('classifyNonAddress — not an address at all', () => {
  const kind = (address: string, extra: Partial<ParseInput> = {}) =>
    classifyNonAddress({ address, countryCode: 'FR', ...extra });

  it('recognises a source category label (all measured ones are spartacus)', () => {
    expect(kind('Bars')).toBe('category');
    expect(kind('Leather & Fetish Shops')).toBe('category');
    expect(kind('Sex Shops/Blue Movies')).toBe('category');
  });

  it('recognises placeholders', () => {
    expect(kind('None')).toBe('placeholder');
    expect(kind('Various locations')).toBe('placeholder');
    expect(kind('Unnamed Road')).toBe('placeholder');
    expect(kind('Sofia (address on request)')).toBe('placeholder');
  });

  it("recognises a text made only of the row's own place names", () => {
    expect(kind('Paris', { city: 'Paris', country: 'France' })).toBe('place');
    expect(
      kind('Paris, Ile-de-France, France', {
        city: 'Paris',
        state: 'Ile-de-France',
        country: 'France',
      }),
    ).toBe('place');
    expect(kind('Berlin\nGermany', { city: 'Berlin', country: 'Germany' })).toBe('place');
  });

  it("uses the caller's place list for names that are not the row's own", () => {
    const knownPlaces = new Set(['turkey', 'wiltonmanors']);
    expect(kind('Turkey', { knownPlaces })).toBe('place');
    expect(kind('Wilton Manors', { knownPlaces })).toBe('place');
    // Without the list it is still not an address, just a weaker label.
    expect(kind('Turkey')).toBe('no_street');
  });

  it('recognises a facility name with no digit and no street word', () => {
    expect(kind('Centre Médico-Social')).toBe('no_street');
    expect(kind('Maison Départementale de la Solidarité')).toBe('no_street');
    expect(kind('Castro District', { countryCode: 'US' })).toBe('no_street');
  });

  it('never classifies a text with a digit, a number stand-in or a street word', () => {
    expect(kind('12 rue des Archives')).toBeNull();
    expect(kind('Bars 12')).toBeNull();
    expect(kind('Pç. Floriano, s/n, Rio de Janeiro', { countryCode: 'BR' })).toBeNull();
    expect(kind('Bulevar Jase Tomica bb, Novi Sad', { countryCode: 'RS' })).toBeNull();
    // A number stand-in with no street word: still an address, just unnumbered.
    expect(kind('Presidente Uriburu s/n', { countryCode: 'AR' })).toBeNull();
    expect(kind('Lange Geer z/n', { countryCode: 'NL' })).toBeNull();
    expect(kind('Broadway Street', { countryCode: 'US' })).toBeNull();
    expect(kind('Mehringdamm', { countryCode: 'DE' })).toBeNull();
    expect(kind('Konradstrasse', { countryCode: 'CH' })).toBeNull();
    expect(kind('Ronda de Sant Pere', { countryCode: 'ES' })).toBeNull();
    expect(kind('Omerpasa sok, Istanbul', { countryCode: 'TR' })).toBeNull();
  });

  it('leaves non-Latin text to the normal parse', () => {
    // norm() drops Cyrillic, so this would otherwise read as "Almaty Kazakhstan".
    expect(
      kind('Almaty\nул. Курмангазы\nKazakhstan', { city: 'Almaty', country: 'Kazakhstan' }),
    ).toBeNull();
    expect(kind('新宿二丁目', { countryCode: 'JP' })).toBeNull();
  });

  it('is checked first in parseAddress, before the country rule', () => {
    const r = parseAddress({ address: 'Bars', countryCode: 'JP' });
    expect(r).toEqual({ ok: false, reason: 'not_an_address', nonAddress: 'category' });
    expect(reason({ address: 'https://example.com', countryCode: 'DE' })).toBe(
      'unsupported_characters',
    );
  });
});

// Each case below is a real row from the 2026-12-20 hand sample (US/DE/CH/CA)
// that the first version of the parser split wrongly.
describe('parseAddress — fixes from the step-2 hand sample', () => {
  const us = { countryCode: 'US', country: 'United States' } as const;
  const ca = { countryCode: 'CA', country: 'Canada' } as const;

  it('keeps a street direction with the street, not the number', () => {
    expect(ok({ ...us, address: '2675 N Pearl St' })).toEqual({
      street: 'N Pearl St',
      houseNumber: '2675',
      addressExtra: null,
    });
    // an attached letter is still part of the number
    expect(ok({ ...ca, address: '11725B Jasper Ave' }).houseNumber).toBe('11725B');
  });

  it('treats a line break as a segment break', () => {
    expect(
      ok({
        ...us,
        city: 'San Antonio',
        address: '2015 San Pedro Ave\nSan Antonio, TX 78212\nUnited States',
      }),
    ).toEqual({ street: 'San Pedro Ave', houseNumber: '2015', addressExtra: null });
  });

  it('places a US state code + ZIP as tail, not as a "floor" supplement', () => {
    expect(
      ok({ ...us, city: 'Miami', address: '3801 Biscayne Boulevard, Miami, FL 33137' }),
    ).toEqual({
      street: 'Biscayne Boulevard',
      houseNumber: '3801',
      addressExtra: null,
    });
    expect(
      ok({
        ...ca,
        city: 'Edmonton',
        address: '11725B Jasper Ave (below Woodys)\nEdmonton AB T5K 0N4\nCanada',
      }),
    ).toEqual({ street: 'Jasper Ave', houseNumber: '11725B', addressExtra: 'below Woodys' });
  });

  it('moves a cross-street note out of the street name', () => {
    expect(ok({ ...us, address: '138 W 25th St (btwn 6th & 7th Ave)' })).toEqual({
      street: 'W 25th St',
      houseNumber: '138',
      addressExtra: 'btwn 6th & 7th Ave',
    });
    expect(ok({ ...us, address: '8852 Sunset Blvd. at Laherty' })).toEqual({
      street: 'Sunset Blvd.',
      houseNumber: '8852',
      addressExtra: 'at Laherty',
    });
    expect(ok({ countryCode: 'DE', address: 'Hohenlohestraße 4-6 (Schwachhausen)' })).toEqual({
      street: 'Hohenlohestraße',
      houseNumber: '4-6',
      addressExtra: 'Schwachhausen',
    });
  });

  it('refuses a post-office box', () => {
    expect(reason({ countryCode: 'DE', address: 'Postfach 21 04 06' })).toBe('street_not_a_name');
    expect(reason({ ...us, address: 'P.O. Box 1234' })).not.toBe('parsed');
  });

  it('refuses a bare street-type word as the street', () => {
    expect(reason({ ...ca, address: '100 Avenue' })).toBe('street_not_a_name');
  });

  it('refuses text with a replacement character (lost encoding)', () => {
    expect(reason({ countryCode: 'DE', address: 'Schiffbr\uFFFDcke 67' })).toBe(
      'unsupported_characters',
    );
  });
});

describe('parseAddress — street/number order from the address templates', () => {
  it('takes the order from the formatter, so it matches the venue page', () => {
    // Israel writes "HaYarkon St 115" (number last), as the template does.
    expect(
      ok({ countryCode: 'IL', address: 'HaYarkon St 115, Tel Aviv', city: 'Tel Aviv' }),
    ).toEqual({
      street: 'HaYarkon St',
      houseNumber: '115',
      addressExtra: null,
    });
    expect(ok({ countryCode: 'HK', address: '687-689 Nathan Road' }).street).toBe('Nathan Road');
  });

  it('refuses block-numbered countries whatever the template says', () => {
    expect(reason({ address: 'Shinjuku 2-chome 16-3', countryCode: 'JP' })).toBe('no_country_rule');
    expect(reason({ address: '16-3 Shinjuku 2-chome', countryCode: 'JP' })).toBe('no_country_rule');
    expect(reason({ address: 'Itaewon-ro 27', countryCode: 'KR' })).toBe('no_country_rule');
  });

  it('drops a number marker from the end of the street', () => {
    expect(ok({ countryCode: 'TR', address: 'Kore Şehitleri Cad. No 29' }).street).toBe(
      'Kore Şehitleri Cad.',
    );
    expect(ok({ countryCode: 'RO', address: 'Bulevardul 21 decembrie 1989 nr 8' }).street).toBe(
      'Bulevardul 21 decembrie 1989',
    );
    expect(reason({ countryCode: 'TR', address: 'No: 161, Beyoğlu' })).not.toBe('parsed');
  });

  it('refuses a street that still carries a number, a bracket, a floor or a neighbourhood', () => {
    // the last number is the floor (K. = kat)
    expect(reason({ countryCode: 'TR', address: 'Ogut Sokak No. 6 K. 3' })).toBe(
      'street_not_a_name',
    );
    expect(reason({ countryCode: 'RO', address: '67 Bulevardul 21 Decembrie 1989' })).toBe(
      'street_not_a_name',
    );
    expect(
      reason({ countryCode: 'IN', address: '130/2 Masjid Moth 1/F and 2/F South Extension 2' }),
    ).toBe('street_not_a_name');
    expect(reason({ countryCode: 'TR', address: 'Hürriyet Mah. No: 134' })).toBe(
      'street_not_a_name',
    );
    expect(
      reason({
        countryCode: 'TR',
        address: 'General Asım Gündüz Cad. (Bahariye Cad.) Halil Etham Sk. No: 34',
      }),
    ).toBe('street_not_a_name');
    expect(reason({ countryCode: 'KH', address: '172 street corner 19' })).toBe(
      'street_not_a_name',
    );
  });
});
