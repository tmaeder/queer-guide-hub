import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Guards 99991797628124: a shared Google place id makes a pair a CANDIDATE, but
// auto-merges only when the names contain one another, neither name is an
// "X @ Y" party, and the house numbers agree. Without the gate the new key would
// merge "SBN" into "Union Club Vauxhall" and "Kabaret 3.0" into "Republik Club".
const sql = readFileSync('supabase/migrations/99991797628124_venue_place_id_dedup_key.sql', 'utf8')
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

const gate = sql.slice(
  sql.indexOf('create or replace function api_private.venue_pair_auto_eligible'),
  sql.indexOf('do $patch$'),
);
const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('do $verify$'));
const shortcut = gate.slice(gate.indexOf('gid:=nullif'), gate.indexOf('return true;'));

describe('venue place-id dedup key', () => {
  it('adds the place-id arm to the sweep candidate keys', () => {
    const arm = patch.slice(patch.indexOf('v_arm text :='), patch.indexOf('v_n int;'));
    expect(arm).toContain(
      "and b.document#>>'{platform_ids,google}'=a.document#>>'{platform_ids,google}'",
    );
    expect(patch).toContain('execute replace(v_src, v_anchor, v_arm || v_anchor)');
    expect(patch).toMatch(
      /if v_n <> 1 then\s+raise exception 'run_dedup_truth_sweep: expected the cross-city venue arm exactly once/,
    );
  });

  it('requires name containment before a place-id match auto-merges', () => {
    expect(shortcut).toContain('position(na in nb)>0 or position(nb in na)>0');
    expect(shortcut).toContain('least(length(na),length(nb))>=3');
  });

  it('refuses party names and conflicting house numbers on the shortcut', () => {
    expect(shortcut).toContain("and coalesce(a->>'name','') !~* '\\s(@|at)\\s'");
    expect(shortcut).toContain("and coalesce(b->>'name','') !~* '\\s(@|at)\\s'");
    expect(shortcut).toMatch(/\n\s+and \(ha is null or hb is null or ha=hb\) then\n/);
  });

  it('keeps the country check ahead of the shortcut', () => {
    expect(gate.indexOf("a->>'country_id' is distinct from b->>'country_id'")).toBeLessThan(
      gate.indexOf('gid:=nullif'),
    );
  });

  it('falls through to the ordinary rules instead of returning true unconditionally', () => {
    expect(gate).not.toMatch(/gid=b#>>'\{platform_ids,google\}' then return true/);
  });
});
