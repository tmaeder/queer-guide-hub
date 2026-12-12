import { describe, expect, it } from 'vitest';
import {
  COMMON_LANGUAGE_CODES,
  ISO_639_1_CODES,
  cleanLanguageCodes,
  isKnownLanguageCode,
  languageName,
  languageOptions,
  orderBySharedLanguages,
} from '@/lib/spokenLanguages';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { previewFilterProfile } from '@/lib/profileLens';

describe('spokenLanguages', () => {
  it('lists every ISO 639-1 code once', () => {
    expect(ISO_639_1_CODES.length).toBe(183);
    expect(new Set(ISO_639_1_CODES).size).toBe(ISO_639_1_CODES.length);
  });

  it('keeps the onboarding languages as the common suggestions', () => {
    expect(COMMON_LANGUAGE_CODES).toContain('de');
    for (const code of COMMON_LANGUAGE_CODES) expect(isKnownLanguageCode(code)).toBe(true);
  });

  it('names a language in the reader’s UI language', () => {
    expect(languageName('de', 'en')).toBe('German');
    expect(languageName('de', 'de')).toBe('Deutsch');
    expect(languageName('sv', 'de')).toBe('Schwedisch');
  });

  it('never renders an unknown code blank', () => {
    expect(languageName('zz', 'en')).toBe('zz');
  });

  it('offers every code, sorted by name', () => {
    const opts = languageOptions('en');
    expect(opts.length).toBeGreaterThan(183);
    const labels = opts.map((o) => o.label);
    expect([...labels].sort((a, b) => a.localeCompare(b, 'en'))).toEqual(labels);
  });

  it('cleans stored values: known codes only, lowercased, no duplicates, order kept', () => {
    expect(cleanLanguageCodes(['DE', 'en', 'de', 'xx', 42, ' fr '])).toEqual(['de', 'en', 'fr']);
    expect(cleanLanguageCodes(null)).toEqual([]);
    expect(cleanLanguageCodes('de')).toEqual([]);
  });
});

describe('public profile languages', () => {
  it('preview mirror shows languages with occupation and education', () => {
    const profile = {
      user_id: 'u',
      occupation: 'Nurse',
      languages: ['de', 'en'],
      privacy_settings: { interests_visibility: 'public' },
    };
    expect(previewFilterProfile(profile, 'public').languages).toEqual(['de', 'en']);
    const hidden = previewFilterProfile(
      { ...profile, privacy_settings: { interests_visibility: 'private' } },
      'public',
    );
    expect(hidden.languages).toBeUndefined();
    expect(hidden.occupation).toBeUndefined();
  });

  it('the RPC migration adds languages next to education, by patch not restatement', () => {
    const sql = readFileSync(
      resolve(
        __dirname,
        '../../../supabase/migrations/99991797028109_profile_public_languages.sql',
      ),
      'utf8',
    );
    expect(sql).toContain("pg_get_functiondef('api_private.get_public_profile_safe(uuid)'");
    expect(sql).toContain("'languages', profile_record.languages");
    expect(sql).not.toMatch(/create\s+or\s+replace\s+function/i);
    expect(sql).toMatch(/raise exception 'expected exactly one/);
  });

  describe('orderBySharedLanguages', () => {
    it('puts languages the viewer speaks first and keeps the rest in order', () => {
      expect(orderBySharedLanguages(['sv', 'en', 'de', 'fr'], ['de', 'fr'])).toEqual([
        { code: 'de', shared: true },
        { code: 'fr', shared: true },
        { code: 'sv', shared: false },
        { code: 'en', shared: false },
      ]);
    });

    it('marks nothing shared when the viewer has no languages', () => {
      expect(orderBySharedLanguages(['de'], null)).toEqual([{ code: 'de', shared: false }]);
      expect(orderBySharedLanguages(['de'], [])).toEqual([{ code: 'de', shared: false }]);
    });

    it('drops unknown codes and duplicates on both sides', () => {
      expect(orderBySharedLanguages(['DE', 'de', 'xx'], ['xx', ' de '])).toEqual([
        { code: 'de', shared: true },
      ]);
      expect(orderBySharedLanguages(null, ['de'])).toEqual([]);
    });
  });
});
