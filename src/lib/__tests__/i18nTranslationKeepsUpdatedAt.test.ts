import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guards `99991797181664`: merge_i18n_translation no longer bumps updated_at. Every bump marked
// the row dirty for the embedding drain (embedding_candidates keys on updated_at, and the
// embedding text reads no *_i18n column) and re-opened it for the nightly city recomputes.
const MIGRATION = '99991797181664_i18n_translation_keeps_updated_at.sql';
const sql = readFileSync(join(process.cwd(), 'supabase/migrations', MIGRATION), 'utf8')
  .split('\n')
  .filter((line) => !/^\s*--/.test(line))
  .join('\n');

const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('$patch$;'));
const verify = sql.slice(sql.indexOf('do $verify$'), sql.indexOf('$verify$;'));

describe('merge_i18n_translation keeps updated_at', () => {
  it('patches the live body instead of restating it', () => {
    expect(patch).toContain('pg_get_functiondef(');
    expect(patch).toContain('execute v_new;');
    expect(sql).not.toMatch(/create or replace function public\.merge_i18n_translation/i);
  });

  it('removes exactly one assignment and refuses any other count', () => {
    expect(patch).toContain("regexp_count(v_def, ',\\s*updated_at = now\\(\\)')");
    expect(patch).toMatch(/if v_hits <> 1 then\s+raise exception/);
    expect(patch).toContain("regexp_replace(v_def, ',\\s*updated_at = now\\(\\)', '')");
  });

  it('verifies the result and raises on each failure', () => {
    expect(verify).toMatch(/if v_def ~ 'updated_at' then\s+raise exception/);
    expect(verify).toContain("'|| jsonb_build_object($1::text, $2::text)'");
    expect(verify).toContain("'is distinct from $2'");
    expect(verify).toMatch(/has_function_privilege\('anon'/);
    expect(verify).toMatch(/has_function_privilege\('authenticated'/);
    expect(verify).not.toMatch(/\bwhere false\b|if \(?false\)? then/);
  });

  it('leaves merge_listing_i18n alone', () => {
    expect(sql).not.toContain('merge_listing_i18n');
  });
});
