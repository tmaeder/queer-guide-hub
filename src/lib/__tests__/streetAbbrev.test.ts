import { describe, expect, it } from 'vitest';
import { expandStreetAbbreviation } from '../streetAbbrev';

const expand = (street: string, cc: string) => expandStreetAbbreviation(street, cc)?.street ?? null;

describe('expandStreetAbbreviation — German-speaking countries', () => {
  it('expands a separate "Str." to Straße in DE and AT', () => {
    expect(expand('Oranienburger Str.', 'DE')).toBe('Oranienburger Straße');
    expect(expand('Landsberger Str', 'DE')).toBe('Landsberger Straße');
    expect(expand('Mariahilfer Str.', 'AT')).toBe('Mariahilfer Straße');
  });

  it('expands a glued "str." keeping the lower case', () => {
    expect(expand('Hauptstr.', 'DE')).toBe('Hauptstraße');
    expect(expand('Langstr.', 'CH')).toBe('Langstrasse');
  });

  it('expands a hyphenated last word', () => {
    expect(expand('Karl-Marx-Str.', 'DE')).toBe('Karl-Marx-Straße');
    expect(expand('General-Guisan-Str.', 'CH')).toBe('General-Guisan-Strasse');
  });

  it('expands a leading "Str." only with its period', () => {
    expect(expand('Str. des 17. Juni', 'DE')).toBe('Straße des 17. Juni');
    expect(expand('Str des 17. Juni', 'DE')).toBeNull();
  });

  it('writes Strasse, not Straße, in CH and LI', () => {
    expect(expand('Badener Str.', 'CH')).toBe('Badener Strasse');
    expect(expand('Landstr.', 'LI')).toBe('Landstrasse');
  });

  it('leaves "St." (Sankt) alone and only touches the Str.', () => {
    expect(expand('St. Pauli Str.', 'DE')).toBe('St. Pauli Straße');
    expect(expand('St.-Georgs-Platz', 'DE')).toBeNull();
  });

  it('does not touch written-out words or change their spelling', () => {
    expect(expand('Fichtenstraße', 'DE')).toBeNull();
    expect(expand('Oberlohnstrasse', 'DE')).toBeNull();
    expect(expand('Seestrasse', 'CH')).toBeNull();
    expect(expand('Augsburger Straße', 'DE')).toBeNull();
  });

  it('refuses a lone "Str." with nothing to name', () => {
    expect(expand('Str.', 'DE')).toBeNull();
  });
});

describe('expandStreetAbbreviation — US and CA', () => {
  it('expands the trailing street type', () => {
    expect(expand('13th St', 'US')).toBe('13th Street');
    expect(expand('Central Ave', 'US')).toBe('Central Avenue');
    expect(expand('Powers Ferry Rd', 'US')).toBe('Powers Ferry Road');
    expect(expand('Electra Blvd', 'CA')).toBe('Electra Boulevard');
    expect(expand('Delaware Ave.', 'US')).toBe('Delaware Avenue');
  });

  it('expands before a trailing directional and keeps the directional', () => {
    expect(expand('Richmond St W', 'CA')).toBe('Richmond Street W');
    expect(expand('Connecticut Ave NW', 'US')).toBe('Connecticut Avenue NW');
  });

  it('never expands a leading or middle St (Saint)', () => {
    expect(expand('St Laurent Blvd', 'CA')).toBe('St Laurent Boulevard');
    expect(expand('St Catherine St E', 'CA')).toBe('St Catherine Street E');
    expect(expand('St. Marks Pl', 'US')).toBe('St. Marks Place');
    expect(expand('St Marks', 'US')).toBeNull();
  });

  it('keeps leading directionals and a leading Dr', () => {
    expect(expand('NW Miami Ct', 'US')).toBe('NW Miami Court');
    expect(expand('Dr Martin Luther King Jr Blvd', 'US')).toBe(
      'Dr Martin Luther King Jr Boulevard',
    );
  });

  it('leaves written-out, all-caps and one-word streets alone', () => {
    expect(expand('N 85th Street', 'US')).toBeNull();
    expect(expand('Bloor Street West', 'CA')).toBeNull();
    expect(expand('MAIN ST', 'US')).toBeNull();
    expect(expand('St', 'US')).toBeNull();
    expect(expand('Waterloo Row', 'CA')).toBeNull();
  });
});

describe('expandStreetAbbreviation — scope', () => {
  it('does nothing for countries without rules', () => {
    expect(expand('Rue St-Denis', 'FR')).toBeNull();
    expect(expand('Baker St', 'GB')).toBeNull();
    expect(expand('Hauptstr.', null as unknown as string)).toBeNull();
  });

  it('names the rule that fired', () => {
    expect(expandStreetAbbreviation('Hauptstr.', 'DE')?.rule).toBe('de:str:glued');
    expect(expandStreetAbbreviation('13th St', 'US')?.rule).toBe('en:st');
  });

  it('ignores empty input', () => {
    expect(expandStreetAbbreviation('', 'DE')).toBeNull();
    expect(expandStreetAbbreviation(null, 'DE')).toBeNull();
  });
});
