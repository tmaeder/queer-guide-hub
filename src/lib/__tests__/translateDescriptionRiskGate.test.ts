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

  it('every table/field the batch translates is one the apply helper accepts', () => {
    const helper = readFileSync(
      resolve(__dirname, '../../../supabase/functions/_shared/ai-suggestions.ts'),
      'utf8',
    );
    const allowed = new Map<string, string[]>();
    const block = helper.slice(helper.indexOf('const TRANSLATION_FIELDS'));
    for (const m of block
      .slice(0, block.indexOf('}'))
      .matchAll(/(\w+): new Set\(\[([^\]]*)\]\)/g)) {
      allowed.set(
        m[1],
        [...m[2].matchAll(/'(\w+)'/g)].map((x) => x[1]),
      );
    }
    const batch = src.slice(src.indexOf('const TABLE_FIELDS'));
    const pairs = [
      ...batch
        .slice(0, batch.indexOf('\n}\n'))
        .matchAll(/(\w+): \{\s*id_field: '\w+',\s*sources: \[([^\]]*)\]/g),
    ];
    expect(pairs.length).toBeGreaterThanOrEqual(10);
    for (const [, table, list] of pairs) {
      for (const [, field] of list.matchAll(/'(\w+)'/g)) {
        expect(allowed.get(table) ?? [], `${table}.${field}`).toContain(field);
      }
    }
  });

  it('does not re-translate a rejection unless the source changed', () => {
    expect(src).toMatch(/\.in\('status', \['pending', 'approved', 'rejected', 'expired'\]\)/);
    // pending/approved always block; a rejection blocks only for the same source.
    expect(src).toMatch(/if \(e\.status === 'pending' \|\| e\.status === 'approved'\) return true/);
    expect(src).toMatch(/if \(e\.status === 'rejected'\) return sameSource/);
  });

  it('the review queue shows held translations with a comparison and a confirm step', () => {
    const sql = readFileSync(
      resolve(
        __dirname,
        '../../../supabase/migrations/99991795978021_review_held_translations.sql',
      ),
      'utf8',
    );
    const view = sql.slice(sql.indexOf('create or replace view'), sql.indexOf('do $verify$'));
    expect(view).toContain("'field', s.proposed_value ->> 'field'");
    expect(view).toContain("'proposed_value', s.proposed_value ->> 'value'");
    expect(view).toMatch(
      /s\.review_notes like 'high-risk destination%'\s*then jsonb_build_object\('requires_confirm', true/,
    );
    expect(view).toContain('with (security_invoker = true)');
    expect(sql).toContain(
      'revoke all on public.admin_review_src_ai_suggestions from public, anon, authenticated',
    );
  });
});
