import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Cross-runtime translation contracts. Native apply, hold, source comparison and
// retry behavior are exercised in isolated/review_translation_autoapply.sql.
const src = readFileSync(
  resolve(__dirname, '../../../supabase/functions/translate-i18n-batch/index.ts'),
  'utf8',
)
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');

describe('translate-i18n-batch automatic application', () => {
  it('accepts description for cities and countries', () => {
    expect(src).toMatch(
      /cities: \{[^}]*sources: \['name', 'description'\][\s\S]*?countries: \{[^}]*sources: \['name', 'description'\]/,
    );
  });

  it('generation and retries use the same atomic writer for every destination', () => {
    const migration = readFileSync(
      resolve(
        __dirname,
        '../../../supabase/migrations/99991797346919_review_translation_autoapply.sql',
      ),
      'utf8',
    );
    const writer = src.match(/supabase\.rpc\(\s*'([^']+)',\s*\{ p_id: inserted\.id \},?\s*\)/)?.[1];
    expect(writer).toBe('auto_apply_ai_translation');
    expect(migration).toContain(`create function public.${writer}(p_id uuid)`);
    expect(migration).toContain(`r:=public.${writer}(s.id);`);
    expect(src).not.toContain('location_is_high_risk');
  });

  it('filters untranslated rows in the database, not only in JS', () => {
    expect(src).toMatch(
      /\.not\(field, 'is', null\)\s*\.is\(`\$\{i18nCol\}->>\$\{body\.locale\}`, null\)/,
    );
  });

  // 99991798031392: a fixed order keeps translated rows at the front and each
  // run re-read all of them (7.7 s against the 8 s statement timeout).
  it('reads after the stored scan cursor in id order, never by updated_at', () => {
    expect(src).toMatch(/if \(after\) query = query\.gt\(cfg\.id_field, after\)/);
    expect(src).toMatch(/: query\.order\(cfg\.id_field, \{ ascending: true \}\)/);
    expect(src).not.toMatch(/order\('updated_at'/);
    expect(src).toMatch(/\.update\(\{ scan_after: nextScanAfter \}\)/);
  });

  it('translates only reachable venues and upcoming events', () => {
    expect(src).toMatch(
      /body\.table === 'venues'\) query = query\.eq\('seo_indexable', true\)\.is\('closed_at', null\)/,
    );
    expect(src).toMatch(
      /body\.table === 'events'\) query = query\.gte\('start_date', new Date\(\)\.toISOString\(\)\)/,
    );
  });

  it('every table/field the batch translates is accepted by the atomic writer', () => {
    const migration = readFileSync(
      resolve(
        __dirname,
        '../../../supabase/migrations/99991797346919_review_translation_autoapply.sql',
      ),
      'utf8',
    );
    const allowed = new Map<string, string[]>();
    const block = migration.slice(
      migration.indexOf('(s.entity_type,field) in('),
      migration.indexOf('and s.locale'),
    );
    for (const [, table, field] of block.matchAll(/\('(\w+)','(\w+)'\)/g)) {
      allowed.set(table, [...(allowed.get(table) ?? []), field]);
    }
    const migrationDirectory = resolve(__dirname, '../../../supabase/migrations');
    const tourExtension = readFileSync(
      resolve(
        migrationDirectory,
        readdirSync(migrationDirectory).find((name) =>
          name.endsWith('_trips_tours_localized_search.sql'),
        )!,
      ),
      'utf8',
    );
    for (const [, field] of tourExtension.matchAll(/\(''tour_departures'',''(\w+)''\)/g)) {
      allowed.set('tour_departures', [...(allowed.get('tour_departures') ?? []), field]);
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
