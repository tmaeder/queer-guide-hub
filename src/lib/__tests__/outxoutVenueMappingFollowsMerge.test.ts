import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Guards 99991797677386: outxout_commit_batch resolves an event's venue through
// outxout_sync_entities, which the venue merge core never updates. The mapped
// id must be followed through duplicate_of_id, or new outxout events keep
// landing on merged-away venues (Anthem Orlando, 2026-11-25).
const sql = readFileSync(
  'supabase/migrations/99991797677386_outxout_venue_mapping_follows_merge.sql',
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('do $verify$'));
const follow = patch.slice(patch.indexOf('v_follow text :='), patch.indexOf('v_n int;'));

describe('outxout venue mapping follows merges', () => {
  it('walks duplicate_of_id with a hop limit', () => {
    expect(follow).toContain('for hop in 1..5 loop');
    expect(follow).toContain(
      'exit when oid is null or not exists(select 1 from venues where id=oid and duplicate_of_id is not null)',
    );
    expect(follow).toContain('select duplicate_of_id into oid from venues where id=oid');
  });

  it('inserts the walk right after the mapping lookup, exactly once', () => {
    expect(patch).toContain('execute replace(v_src, v_anchor, v_anchor || v_follow)');
    expect(patch).toMatch(/if v_n <> 1 then\s+raise exception 'outxout_commit_batch/);
    expect(patch).toContain('select target_id into oid from outxout_sync_entities');
  });

  it('leaves the mapping rows alone', () => {
    expect(sql).not.toMatch(/update\s+(public\.)?outxout_sync_entities/i);
  });
});
