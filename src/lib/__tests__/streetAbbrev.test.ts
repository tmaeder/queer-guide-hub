import { describe, expect, it } from 'vitest';
import { expandStreetAbbreviation } from '../streetAbbrev';

const expand = (street: string, cc: string) => expandStreetAbbreviation(street, cc)?.street ?? null;

describe('expandStreetAbbreviation — German-speaking countries', () => {
  const rule = (street: string, cc: string) => expandStreetAbbreviation(street, cc)?.rule ?? null;

  it('expands a separate "Str." to Strasse in all four countries', () => {
    expect(expand('Oranienburger Str.', 'DE')).toBe('Oranienburger Strasse');
    expect(expand('Landsberger Str', 'DE')).toBe('Landsberger Strasse');
    expect(expand('Mariahilfer Str.', 'AT')).toBe('Mariahilfer Strasse');
    expect(expand('Badener Str.', 'CH')).toBe('Badener Strasse');
  });

  it('expands a glued "str." keeping the lower case', () => {
    expect(expand('Hauptstr.', 'DE')).toBe('Hauptstrasse');
    expect(expand('Langstr.', 'CH')).toBe('Langstrasse');
    expect(expand('Landstr.', 'LI')).toBe('Landstrasse');
  });

  it('expands a hyphenated last word', () => {
    expect(expand('Karl-Marx-Str.', 'DE')).toBe('Karl-Marx-Strasse');
    expect(expand('General-Guisan-Str.', 'CH')).toBe('General-Guisan-Strasse');
  });

  it('expands a leading "Str." only with its period', () => {
    expect(expand('Str. des 17. Juni', 'DE')).toBe('Strasse des 17. Juni');
    expect(expand('Str des 17. Juni', 'DE')).toBeNull();
  });

  it('writes an existing Straße as Strasse, as a word and inside a compound', () => {
    expect(expand('Augsburger Straße', 'DE')).toBe('Augsburger Strasse');
    expect(expand('Fichtenstraße', 'DE')).toBe('Fichtenstrasse');
    expect(expand('Straße des 17. Juni', 'DE')).toBe('Strasse des 17. Juni');
    expect(expand('Straßenbahnweg', 'AT')).toBe('Strassenbahnweg');
    expect(rule('Fichtenstraße', 'DE')).toBe('de:ss');
  });

  it('changes only the street word, not other ß', () => {
    expect(expand('Große Freiheit', 'DE')).toBeNull();
    expect(expand('Große Str.', 'DE')).toBe('Große Strasse');
    expect(expand('Große Straße', 'DE')).toBe('Große Strasse');
  });

  it('names the rule that fired', () => {
    expect(rule('Hauptstr.', 'DE')).toBe('de:str:glued');
    expect(rule('Berliner Str.', 'DE')).toBe('de:str:word');
    expect(rule('Str. des 17. Juni', 'DE')).toBe('de:str:leading');
  });

  it('leaves "St." (Sankt) alone and only touches the Str.', () => {
    expect(expand('St. Pauli Str.', 'DE')).toBe('St. Pauli Strasse');
    expect(expand('St.-Georgs-Platz', 'DE')).toBeNull();
  });

  it('leaves a street already written with ss alone', () => {
    expect(expand('Oberlohnstrasse', 'DE')).toBeNull();
    expect(expand('Seestrasse', 'CH')).toBeNull();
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
