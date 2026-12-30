import { describe, expect, it } from 'vitest';
import {
  cleanOrganisationDescription,
  organisationDescriptionIssues,
  validateOrganisationDescriptionEdit,
  organisationDescriptionProtectedFacts,
} from '../../../supabase/functions/_shared/organisation-description';

describe('venue and organisation description cleanup', () => {
  it('rejects editorial output that retains generic promotional filler', () => {
    const text = 'MAP Cafe offers a unique experience of cuisine made with local ingredients.';
    expect(
      validateOrganisationDescriptionEdit(
        text,
        { description: text, language: 'en', review: false },
        'MAP Cafe',
      ),
    ).toContain('promotional_filler');
    expect(
      validateOrganisationDescriptionEdit(
        text,
        {
          description: 'MAP Cafe serves cuisine made with local ingredients.',
          language: 'en',
          review: false,
        },
        'MAP Cafe',
      ),
    ).toEqual([]);
  });
  it('does not mistake an actual venue name for promotional prose', () => {
    const text = 'Hidden Gem is a café in London.';
    expect(organisationDescriptionIssues(text, 'en', 'Hidden Gem')).toEqual([]);
    expect(
      validateOrganisationDescriptionEdit(
        text,
        { description: text, language: 'en', review: false },
        'Hidden Gem',
      ),
    ).toEqual([]);
  });
  it.each([
    [
      'La Bellevilloise is a cultural venue in the heart of Paris.',
      'La Bellevilloise is a cultural venue in Paris.',
    ],
    [
      'Nestled in Berlin, the clinic is open 12h to 18h. No step-free entrance.',
      'In Berlin, the clinic is open 12h to 18h. No step-free entrance.',
    ],
    ['The bar is nestled in Barcelona.', 'The bar is in Barcelona.'],
    ['A bar nestled in Barcelona.', 'A bar located in Barcelona.'],
  ])('removes observed location hype while preserving practical facts: %s', (source, expected) => {
    expect(cleanOrganisationDescription(source)).toBe(expected);
    expect(cleanOrganisationDescription(expected)).toBe(expected);
  });
  it('protects proper names containing location-hype words', () => {
    const name = 'In the Heart of Paris';
    const text = 'In the Heart of Paris is a café in London.';
    expect(cleanOrganisationDescription(text, name)).toBe(text);
  });
  it('leaves non-Latin proper-name language decisions to the independent verifier', () => {
    const source =
      'Ada Ciganlija is a location in Градска општина Чукарица, Serbia, known for being clothing-optional and naturist.';
    expect(organisationDescriptionIssues(source)).toContain('needs_english');
    expect(
      validateOrganisationDescriptionEdit(source, {
        description: source,
        language: 'en',
        review: false,
      }),
    ).toEqual([]);
    expect(
      validateOrganisationDescriptionEdit(source, {
        description: source,
        language: 'ru',
        review: false,
      }),
    ).toContain('editorial_review');
  });
  it('gives the editor an explicit checklist without weakening numeric and contact checks', () => {
    const source =
      '1. Open 12h to 18h. Call 06 34 03 16 75. info@example.org https://example.org/2026';
    expect(organisationDescriptionProtectedFacts(source)).toEqual({
      protected_numbers: ['1', '12', '18', '06', '34', '03', '16', '75', '2026'],
      protected_contacts: ['info@example.org', 'https://example.org/2026'],
    });
    expect(
      validateOrganisationDescriptionEdit(source, {
        description: source.replace('12h', '12:00'),
        language: 'en',
        review: false,
      }),
    ).toContain('numeric_fact_changed');
  });
  it('turns exact importer boilerplate into factual prose and removes adjacent repeated locations', () => {
    expect(
      cleanOrganisationDescription(
        'Peitschenhandel is listed by Out x Out under Shops in Berlin, Germany, Germany.',
      ),
    ).toBe('Peitschenhandel is a shop in Berlin, Germany.');
    expect(
      cleanOrganisationDescription(
        'Hotel Zena is listed by Out x Out under Hotels in Washington D.C., Washington D.C., United States.',
      ),
    ).toBe('Hotel Zena is a hotel in Washington D.C., United States.');
    expect(
      cleanOrganisationDescription(
        'Clinic is listed by Pride Places under Health & Medical (Chiropractor - D.C.) in Scottsdale, AZ.',
      ),
    ).toBe('Clinic is listed under Health & Medical (Chiropractor - D.C.) in Scottsdale, AZ.');
    const original = 'The café is listed by a newspaper as a community venue.';
    expect(cleanOrganisationDescription(original)).toBe(original);
  });
  it('removes markup and duplicate prose without losing clinical or access limitations', () => {
    const paragraph =
      'Taylor Haaf (they/them) offers couples therapy. Not a certified sex therapist. No step-free entrance. Sessions cost €90.';
    const source = `<p>${paragraph}</p><p>${paragraph}</p><p>Read more</p>`;
    expect(cleanOrganisationDescription(source)).toBe(paragraph);
    expect(cleanOrganisationDescription(paragraph)).toBe(paragraph);
  });
  it('keeps both source languages until verified editorial processing', () => {
    const source =
      'English below\n\nWillkommen! Wir bieten Beratung für unsere Gemeinschaft.\n\nWe provide community advice.';
    const cleaned = cleanOrganisationDescription(source);
    expect(cleaned).toContain('Wir bieten');
    expect(cleaned).toContain('We provide');
    expect(organisationDescriptionIssues(cleaned)).toContain('mixed_language');
  });
  it('uses source language metadata but does not treat a proper name as foreign prose', () => {
    expect(organisationDescriptionIssues('Counselling for adults.', 'de')).toContain(
      'needs_english',
    );
    expect(organisationDescriptionIssues('La Nuit is a bar in Zürich.', 'en')).toEqual([]);
  });
  it('routes hype and import placeholders for attention', () => {
    expect(organisationDescriptionIssues('Discover our hidden gem.')).toContain(
      'promotional_filler',
    );
    expect(organisationDescriptionIssues('Auto-created from directory import')).toContain(
      'placeholder_description',
    );
  });
  it('allows translated facts and rejects changes to prices, ages, times and contacts', () => {
    const source = 'Beratung für Erwachsene ab 18. €90. 19:30. info@example.org';
    const translated = 'Counselling for adults aged 18+. €90. 19:30. info@example.org';
    const output = (description: string) => ({ description, language: 'en', review: false });
    expect(validateOrganisationDescriptionEdit(source, output(translated))).toEqual([]);
    expect(
      validateOrganisationDescriptionEdit(source, output(translated.replace('€90', '€80'))),
    ).toContain('numeric_fact_changed');
    expect(
      validateOrganisationDescriptionEdit(
        source,
        output(translated.replace('info@example.org', '')),
      ),
    ).toContain('contact_removed');
    expect(
      validateOrganisationDescriptionEdit(
        source,
        output(translated + ' Opening hours are not specified.'),
      ),
    ).toContain('editorial_commentary');
  });
});
