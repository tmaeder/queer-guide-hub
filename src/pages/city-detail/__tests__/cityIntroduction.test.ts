import { describe, expect, it } from 'vitest';
import { cityIntroduction, plainDescription } from '../cityIntroduction';

describe('cityIntroduction', () => {
  it('uses a short description once, without an empty lead', () => {
    expect(cityIntroduction('Capital of Germany.', null)).toEqual({
      lead: 'Capital of Germany.',
      showDescription: false,
    });
    expect(cityIntroduction(null, null)).toEqual({ lead: '', showDescription: false });
  });

  it('keeps the full description available behind an editorial hook', () => {
    expect(cityIntroduction('Capital of Germany.', 'A city of many routes.')).toEqual({
      lead: 'A city of many routes.',
      showDescription: true,
    });
  });

  it('preserves later paragraphs in About', () => {
    expect(cityIntroduction('An introduction.\n\nMore local context.', null)).toEqual({
      lead: 'An introduction.',
      showDescription: true,
    });
  });

  it('uses a complete sentence from long single-paragraph copy', () => {
    const description = `An introduction. ${'More local context. '.repeat(30)}`;
    expect(cityIntroduction(description, null)).toEqual({
      lead: 'An introduction.',
      showDescription: true,
    });
  });

  it('bounds unusually long sentences and handles invalid locales', () => {
    const description = 'A long introduction with local context '.repeat(20);
    const result = cityIntroduction(description, null, 'invalid_locale');
    expect(result.lead.length).toBeLessThanOrEqual(261);
    expect(result.lead.endsWith('…')).toBe(true);
    expect(result.showDescription).toBe(true);
  });

  it('segments sentences in languages without spaces', () => {
    const result = cityIntroduction(
      `街の紹介です。${'地域についての詳しい情報です。'.repeat(30)}`,
      null,
      'ja',
    );
    expect(result.lead).toBe('街の紹介です。');
    expect(result.showDescription).toBe(true);
  });
});

describe('abbreviations do not end the lead', () => {
  const more = ' It has bars and a beach. '.repeat(20);
  it.each([
    ['en', 'St. Augustine is a city in Florida, United States.'],
    ['de', 'St. Gallen ist eine Stadt in der Schweiz.'],
    ['en', 'Saint Paul, often written St. Paul, is the capital of Minnesota.'],
    ['fr', 'Ste. Anne est une ville du Manitoba.'],
    ['en', 'Ft. Lauderdale is a city north of Miami.'],
    ['en', 'Mt. Pleasant is a town near Charleston.'],
    ['en', 'Washington, D.C. is the capital of the United States.'],
    ['en', 'Charlotte Amalie is the capital of the U.S. Virgin Islands.'],
    ['en', 'Named after John F. Kennedy, it lies on the coast.'],
    ['de', 'Die Stadt wurde am 3. Mai gegründet.'],
    ['de', 'Köln hat ca. 1,1 Millionen Einwohner.'],
  ])('%s: %s', (locale, sentence) => {
    expect(cityIntroduction(sentence + more, null, locale).lead).toBe(sentence);
  });
  it('still ends a sentence that closes with an abbreviation', () => {
    expect(cityIntroduction(`Portland is a city in the U.S.${more}`, null).lead).toBe(
      'Portland is a city in the U.S.',
    );
  });
});

describe('plainDescription', () => {
  it('turns editor HTML into paragraphs', () => {
    expect(
      plainDescription(
        '<p>Geneva is a <strong>city</strong>.</p><p>Bars &amp; caf&eacute;s<br>open late.</p>',
      ),
    ).toBe('Geneva is a city.\n\nBars & cafés\nopen late.');
  });
  it('leaves plain text and comparison signs alone', () => {
    const text = 'Under < 5 km from the station > 3 bars.\n\nR&B nights.';
    expect(plainDescription(text)).toBe(text);
  });
  it('returns null for empty markup', () => {
    expect(plainDescription('<p></p>')).toBeNull();
  });
});
