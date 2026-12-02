import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/99991796106420_review_region_records.sql'),
  'utf8',
)
  .replace(/^\s*--.*$/gm, '')
  .toLowerCase();
const fn = sql.slice(sql.indexOf('create or replace function'), sql.indexOf('$fn$;'));

describe('99991796106420: region records RPC', () => {
  it('is gated on the geography source the caller may read', () => {
    expect(fn).toContain("'geography' = any(public.admin_review_authorized_source_keys())");
    expect(sql).toMatch(
      /revoke all on function public\.get_admin_review_region_records\(\) from public, anon/,
    );
  });
  it('reads only', () => {
    expect(fn).toContain('stable');
    expect(fn).not.toMatch(/\b(update|insert|delete)\s/);
  });
  it('covers both kinds and only blocked geography cases', () => {
    expect(fn).toContain("w.work_stage = 'blocked'");
    expect(fn).toContain("c.slug like 'tmp-%'");
    expect(fn).toContain("'not_a_city'");
  });
  it('asserts its gate at apply time', () => {
    expect(sql).toContain("raise exception 'p1 failed");
  });
});
