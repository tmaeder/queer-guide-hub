import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261219091325: when an event is merged into another one, its auto
 * observance links follow it to the survivor instead of being demoted to review
 * on a row nothing renders. Comment lines are stripped so the header cannot
 * satisfy an assertion.
 */
const sql = readFileSync(
  join(
    __dirname,
    '../../..',
    'supabase/migrations/20261219091325_observance_link_carry_merged_links.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const carry = sql.slice(sql.indexOf('v_carry text := $carry$'), sql.indexOf('$carry$;'));
const patch = sql.slice(sql.indexOf('$carry$;'), sql.indexOf('end\n$patch$;'));
const repair = sql.slice(sql.indexOf('do $repair$'), sql.indexOf('$repair$;'));
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('observance links follow merged events', () => {
  it('patches the function in place, ahead of the demotion, exactly once', () => {
    expect(sql).toContain(
      "pg_get_functiondef('public.run_observance_link(text, timestamptz)'::regprocedure)",
    );
    expect(sql).not.toMatch(/create or replace function public\.run_observance_link/i);
    expect(patch).toContain('execute replace(v_src, v_needle, v_carry || v_needle)');
    expect(patch).toMatch(/<> 1 then\s+raise exception/);
    expect(sql).toContain(
      "v_needle text := E'  -- demotion: an auto link whose event no longer qualifies'",
    );
  });

  it('drops a stranded auto link where the survivor already holds the day', () => {
    expect(carry).toMatch(/delete from public\.event_observances eo/);
    for (const block of [carry, repair]) {
      const del = block.slice(
        block.indexOf('delete from'),
        block.indexOf(';', block.indexOf('delete from')),
      );
      expect(del).toContain('e.duplicate_of_id is not null');
      expect(del).toContain("eo.method = 'auto'");
      expect(del).toContain(
        'k.event_id = e.duplicate_of_id and k.observance_id = eo.observance_id',
      );
    }
  });

  it('moves a linked auto link to a live survivor and stamps where it came from', () => {
    expect(carry).toContain("where eo.method = 'auto' and eo.status = 'linked'");
    expect(carry).toContain('k.duplicate_of_id is null');
    expect(carry).toContain('set event_id = m.keep_id');
    expect(carry).toContain("jsonb_build_object('carried_from', m.event_id::text)");
    expect(carry).toContain('distinct on (e.duplicate_of_id, eo.observance_id)');
  });

  it('never touches human rows', () => {
    expect(carry).not.toMatch(/method = 'human'/);
    expect(repair).not.toMatch(/method = 'human'/);
    expect(verify).toContain('pg_temp._eo_human_before');
  });

  it('restores the demoted confirmed link onto the survivor as linked', () => {
    const upd = repair.slice(repair.indexOf('update public.event_observances'));
    expect(upd).toContain('set event_id = e.duplicate_of_id');
    expect(upd).toContain("status = 'linked'");
    expect(upd).toContain("(eo.evidence - 'demoted')");
    expect(upd).toContain("eo.evidence ? 'resolved_by' and eo.evidence ? 'demoted'");
    expect(upd).toContain('and not exists (select 1 from public.event_observances x');
  });

  it('verifies the end state, and every check raises', () => {
    for (const p of ['P1', 'P2', 'P3', 'P4', 'P5']) {
      expect(verify).toMatch(new RegExp(`raise exception '${p} failed`));
    }
    expect(verify.match(/if v_n <> 0 then/g)).toHaveLength(4);
    expect(verify).not.toMatch(/where false|if \(?false\)? then/);
  });
});
