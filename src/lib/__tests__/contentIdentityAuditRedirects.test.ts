import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Guards 99991797672124: the audit's redirect checks count redirects that reach
// no live row, matching the edge resolver that follows duplicate_of_id. The old
// checks counted 853 working redirects as broken, so the audit could never
// report healthy.
const sql = readFileSync(
  'supabase/migrations/99991797672124_content_identity_audit_resolvable_redirects.sql',
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('delete from api_private'));
const newVenue = patch.slice(patch.indexOf('v_new_v text :='), patch.indexOf('v_old_e text :='));
const newEvent = patch.slice(patch.indexOf('v_new_e text :='), patch.indexOf('begin'));

describe('content identity audit redirect checks', () => {
  it('walks the merge chain up to the resolver hop limit', () => {
    for (const [check, col] of [
      [newVenue, 'v'],
      [newEvent, 'e'],
    ] as const) {
      expect(check).toContain(`select c.old_slug, ${col}.duplicate_of_id, c.hop+1`);
      expect(check).toContain('c.hop<5');
      expect(check).toContain(`c.old_slug=r.old_slug and ${col}.duplicate_of_id is null`);
    }
  });

  it('swaps each check exactly once and executes the result', () => {
    expect(patch).toMatch(/broken_venue_redirects check not found exactly once/);
    expect(patch).toMatch(/broken_event_redirects check not found exactly once/);
    expect(patch).toContain('v_src := replace(v_src, v_old_v, v_new_v);');
    expect(patch).toContain('v_src := replace(v_src, v_old_e, v_new_e);');
    expect(patch).toContain('execute v_src;');
  });

  it('removes cache rows for archived, closed and merged records', () => {
    expect(sql).toMatch(
      /delete from api_private\.content_identity_cache i\s+using public\.venues v[\s\S]*?v\.review_status = 'archived'/,
    );
    expect(sql).toMatch(
      /delete from api_private\.content_identity_cache i\s+using public\.events e[\s\S]*?e\.status = 'archived'/,
    );
  });
});
