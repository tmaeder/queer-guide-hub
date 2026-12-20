import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Guards 99991797779111: venue duplicate pairs found by a shared Google place
// id stay open for a person instead of being closed by the default deny,
// which rejected 11 such pairs of which 8 were real duplicates.
const sql = readFileSync(
  'supabase/migrations/99991797779111_place_id_pairs_skip_default_deny.sql',
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('do $verify$'));
const skip = patch.slice(patch.indexOf('v_skip text :='), patch.indexOf('v_n int;'));

describe('place-id dedup pairs skip the default deny', () => {
  it('excludes only dedup-review cases whose reason is google_place_id', () => {
    expect(skip).toContain(
      "and not (wl.item->>'queue_type' = 'dedup-review' and wl.item#>>'{meta,reason}' = 'google_place_id')",
    );
  });

  it('appends the exclusion after the keep_reasons filter, exactly once', () => {
    expect(patch).toContain(
      "v_anchor text := $a$and coalesce(wl.outcome->>'reason','') <> all(keep_reasons)$a$;",
    );
    expect(patch).toContain('execute replace(v_src, v_anchor, v_anchor || v_skip)');
    expect(patch).toMatch(/if v_n <> 1 then\s+raise exception 'run_review_default_deny/);
  });

  it('keeps the function private', () => {
    expect(sql).toMatch(
      /revoke all on function api_private\.run_review_default_deny\(integer,boolean\) from public, anon, authenticated, service_role/,
    );
  });

  it('fails the migration if the exclusion is missing after the patch', () => {
    expect(sql).toMatch(
      /if position\([\s\S]*?google_place_id[\s\S]*?\) = 0 then\s+raise exception 'P1 failed/,
    );
  });
});
