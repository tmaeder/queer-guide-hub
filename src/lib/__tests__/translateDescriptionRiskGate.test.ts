import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// translate-i18n-batch: a city or country description in a high-risk country
// must be stored for review, never auto-applied. Asserted over comment-stripped
// source because the function's comments quote the phrases being checked.
const src = readFileSync(
  resolve(__dirname, '../../../supabase/functions/translate-i18n-batch/index.ts'),
  'utf8',
)
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');

describe('translate-i18n-batch description risk gate', () => {
  it('accepts description for cities and countries', () => {
    expect(src).toMatch(
      /cities: \{[^}]*sources: \['name', 'description'\][\s\S]*?countries: \{[^}]*sources: \['name', 'description'\]/,
    );
  });

  it('scopes the gate to city and country descriptions', () => {
    expect(src).toMatch(
      /const riskGated =\s*field === 'description' && \(body\.table === 'cities' \|\| body\.table === 'countries'\)/,
    );
  });

  it('asks location_is_high_risk and fails closed', () => {
    expect(src).toContain("supabase.rpc('location_is_high_risk'");
    expect(src).toMatch(/if \(riskErr \|\| risky !== false\) heldForReview\.add\(id\)/);
  });

  it('stores held rows as pending and skips the apply', () => {
    expect(src).toMatch(/heldForReview\.has\(id\)\s*\?\s*\{ status: 'pending'/);
    const skip = src.indexOf('if (heldForReview.has(id)) {');
    const apply = src.indexOf('await applySuggestion(');
    expect(skip).toBeGreaterThan(0);
    expect(skip).toBeLessThan(apply);
    expect(src.slice(skip, apply)).toMatch(/held\+\+\s*continue/);
  });

  it('filters untranslated rows in the database, not only in JS', () => {
    expect(src).toMatch(
      /\.not\(field, 'is', null\)\s*\.is\(`\$\{i18nCol\}->>\$\{body\.locale\}`, null\)/,
    );
  });

  it('translates only reachable venues and upcoming events', () => {
    expect(src).toMatch(
      /body\.table === 'venues'\) query = query\.eq\('seo_indexable', true\)\.is\('closed_at', null\)/,
    );
    expect(src).toMatch(
      /body\.table === 'events'\) query = query\.gte\('start_date', new Date\(\)\.toISOString\(\)\)/,
    );
  });
});
