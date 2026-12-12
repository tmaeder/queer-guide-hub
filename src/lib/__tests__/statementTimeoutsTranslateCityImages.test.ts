import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const MIGRATION = resolve(
  ROOT,
  'supabase/migrations/99991797087842_statement_timeouts_translate_and_city_images.sql',
);
const TRANSLATE = resolve(ROOT, 'supabase/functions/marketplace-translate/index.ts');

const strip = (s: string) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n');
const sql = strip(readFileSync(MIGRATION, 'utf8'));
const statements = sql.slice(0, sql.indexOf('do $verify$'));

describe('marketplace-translate load query is served by a partial index', () => {
  it('builds the index over exactly the untranslated active rows', () => {
    expect(statements).toMatch(
      /create index if not exists marketplace_listings_untranslated_de_idx\s+on public\.marketplace_listings \(source_type, id\)\s+where status = 'active' and \(title_i18n ->> 'de'\) is null;/,
    );
  });

  it('the function still filters on the index predicate', () => {
    const src = strip(readFileSync(TRANSLATE, 'utf8').replace(/^\s*\/\/.*$/gm, ''));
    expect(src).toMatch(/\.eq\('status', 'active'\)/);
    expect(src).toMatch(/\.filter\('title_i18n->>de', 'is', null\)/);
    expect(src).toMatch(/\.order\('id', \{ ascending: true \}\)/);
  });
});

describe('entities_due_for_queer_image city branch', () => {
  const city = statements.slice(
    statements.indexOf("IF p_entity_type = 'city'"),
    statements.indexOf("ELSIF p_entity_type = 'country'"),
  );

  it('probes venues and events per remaining city', () => {
    expect(city.length).toBeGreaterThan(200);
    expect(city).toContain('WITH remaining AS MATERIALIZED');
    expect(city).toContain(
      'LEFT JOIN LATERAL (SELECT true AS has FROM venues v WHERE v.city_id = r.id LIMIT 1) hv ON true',
    );
    expect(city).toContain(
      'LEFT JOIN LATERAL (SELECT true AS has FROM events e WHERE e.city_id = r.id LIMIT 1) he ON true',
    );
    expect(city).not.toMatch(/ORDER BY\s*\(\s*EXISTS/i);
  });

  it('keeps the old ranking and exclusion', () => {
    expect(city).toMatch(
      /ORDER BY\s+\(hv\.has IS NOT NULL\) DESC,\s+\(he\.has IS NOT NULL\) DESC,\s+r\.population DESC NULLS LAST/,
    );
    expect(city).toMatch(/el\.step = 'queer_image_backfill'\s+AND el\.entity_type = 'city'/);
    expect(city).toMatch(/c\.duplicate_of_id IS NULL\s+AND c\.name IS NOT NULL/);
  });

  it('keeps the function service_role only', () => {
    expect(sql).toMatch(
      /revoke all on function public\.entities_due_for_queer_image\(text, integer\) from public, anon, authenticated;/,
    );
    expect(sql).toMatch(
      /grant execute on function public\.entities_due_for_queer_image\(text, integer\) to service_role;/,
    );
  });
});
