import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = resolve(__dirname, '../../../supabase/migrations');
const file = readdirSync(dir).find((f) => f.endsWith('_hot_rpc_read_paths.sql'));
if (!file) throw new Error('migration hot_rpc_read_paths not found');
// Strip line comments: the header describes the old code.
const sql = readFileSync(resolve(dir, file), 'utf8').replace(/--[^\n]*/g, '');
const statements = sql.slice(0, sql.indexOf('do $verify$'));

/** Body of one `create or replace function <name>(` up to its closing `$fn$;`. */
function fn(name: string): string {
  const start = statements.indexOf(`create or replace function ${name}(`);
  expect(start, `${name} is defined`).toBeGreaterThan(-1);
  return statements.slice(start, statements.indexOf('$fn$;', start));
}

describe('personality_public_editorial', () => {
  const body = fn('api_private.personality_public_editorial');
  it('keeps the visibility rule and never serialises the whole row', () => {
    expect(body).toContain("p.visibility = 'public'");
    expect(body).toContain('p.duplicate_of_id is null');
    expect(body).toContain("c.verification_status = 'verified'");
    expect(body).toContain("ct.status = 'published'");
    expect(body).not.toMatch(/to_jsonb\(p\)/);
    expect(body).toMatch(/language plpgsql stable security definer/);
  });
});

describe('admin review summaries', () => {
  it('summary still refuses non-staff', () => {
    const body = fn('api_private.get_admin_review_summary');
    expect(body).toMatch(
      /if not public\.has_any_role_jwt\(array\['admin','moderator','editor'\][^)]*\) then\s+raise exception[^;]*errcode='42501'/,
    );
    expect(body).not.toContain('execute format');
  });
  it('work summary computes source keys once per call', () => {
    const body = fn('api_private.get_admin_review_work_summary');
    expect(body).not.toContain('admin_review_authorized_source_keys');
    expect(body).toMatch(/set enable_nestloop to 'off'/);
  });
  it('indexes the 24h machine-decision reads', () => {
    for (const idx of [
      'admin_review_repairs (created_at)',
      "admin_review_decisions (decided_at) where actor_kind = 'automation'",
      'entity_review_queue (reviewed_at)',
      'dedup_review_queue (reviewed_at)',
    ]) {
      expect(statements).toContain(idx);
    }
  });
});

describe('kink_filter_terms_list', () => {
  const body = fn('public.kink_filter_terms_list');
  it('serves registry rows only, read live', () => {
    const ret = body.slice(body.indexOf('return query'));
    expect(ret).toMatch(
      /from public\.kink_filter_terms k\s+join public\.unified_tags t on t\.id = k\.tag_id\s+where k\.enabled and t\.status = 'active' and t\.merged_into_id is null/,
    );
  });
  it('counts hide safety-gated rows from anon', () => {
    expect(body).toContain('(not e.safety_gated or v_signed_in)');
    expect(body).toContain('(not v.safety_gated or v_signed_in)');
    expect(body).toContain('where c.signed_in = v_signed_in and c.slugs = v_slugs');
  });
  it('cache is not readable by clients', () => {
    expect(statements).toContain(
      'revoke all on api_private.kink_filter_count_cache from public, anon, authenticated;',
    );
  });
});
