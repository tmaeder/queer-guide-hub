import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/99991796104781_geo_verify_border_coast_tolerance.sql'),
  'utf8',
)
  .replace(/^\s*--.*$/gm, '')
  .toLowerCase();
const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('end $patch$'));

describe('99991796104781: border and coast tolerance in the country check', () => {
  it('patches geo_cms_verify at one exact anchor instead of restating it', () => {
    expect(patch).toContain("pg_get_functiondef('api_private.geo_cms_verify(uuid)'::regprocedure)");
    expect(patch).toContain('<> 1 then');
    expect(patch).toContain('execute replace(v_def, v_anchor, v_add)');
  });
  it('accepts a neighbour polygon only within 2.5 km, and no polygon only within 25 km when the assigned country is nearest', () => {
    expect(patch).toContain('2500)))');
    expect(patch).toContain('25000))');
    expect(patch).toMatch(/limit 1\) = co\.code\)/);
  });
  it('records the raw result and never writes the country', () => {
    expect(patch).toContain("'border_tolerance:'||v_iso");
    expect(patch).toContain("'coastal_tolerance'");
    expect(patch).not.toMatch(/update\s+public\.cities/);
  });
  it('asserts the patch landed, with comments stripped', () => {
    expect(sql).toContain("raise exception 'p1 failed");
    expect(sql).toContain("regexp_replace(pg_get_functiondef('api_private.geo_cms_verify(uuid)'");
  });
});
