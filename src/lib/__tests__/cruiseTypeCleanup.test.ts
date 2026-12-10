import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guard for migration 99991796899616: event_type 'cruise' means a multi-day
// voyage. Assertions run over comment-stripped SQL, because the header quotes
// the old cruise arm and the defect rows verbatim.
const MIGRATION = '99991796899616_cruise_type_cleanup';
const raw = readFileSync(join(process.cwd(), 'supabase/migrations', `${MIGRATION}.sql`), 'utf8');
const sql = raw
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');
const between = (a: string, b: string) => {
  const i = sql.indexOf(a);
  const j = sql.indexOf(b, i + a.length);
  expect(i, `anchor ${a}`).toBeGreaterThan(-1);
  expect(j, `anchor ${b}`).toBeGreaterThan(i);
  return sql.slice(i, j);
};

describe('cruise type cleanup migration', () => {
  it('defines one verdict function, immutable, reading the title first', () => {
    const fn = between('create or replace function public.cruise_type_verdict', '$fn$;');
    expect(fn).toMatch(/immutable/);
    expect(fn).toMatch(/when t !~\* vessel then/);
    expect(fn).toMatch(
      /when t ~\* party then case when t ~\* fetish then 'fetish' else 'party' end/,
    );
    expect(fn).toMatch(/when h < 20 then 'party'/);
  });

  it('patches infer_event_type from its live definition, never restating it', () => {
    const seal = between('do $seal$', '$seal$;');
    expect(seal).toMatch(
      /pg_get_functiondef\('public\.infer_event_type\(text,text\)'::regprocedure\)/,
    );
    expect(seal).toMatch(/<> 1/);
    expect(seal).toMatch(/execute replace\(replace\(v_src, v_from1, v_to1\), v_from2, v_to2\)/);
    expect(sql).not.toMatch(/create or replace function public\.infer_event_type/i);
  });

  it('protects editor-confirmed voyages and human type edits', () => {
    expect(sql).toMatch(/h\.actor_kind = 'human' and h\.changed_fields && array\['event_type'\]/);
    expect(sql).toMatch(
      /delete from _cruise_cls c where exists \(select 1 from public\.cruise_sailings s/,
    );
  });

  it('re-infers misfires only into party, fetish or fundraiser, else other', () => {
    const move = between(
      'create temporary table _cruise_move',
      'create temporary table _cruise_keep',
    );
    expect(move).toMatch(/in \('party', 'fetish', 'fundraiser'\)/);
    expect(move).toMatch(/else 'other'/);
    expect(move).toMatch(/where c\.verdict <> 'cruise'/);
  });

  it('stamps provenance with this version and keeps the previous stamp', () => {
    const upd = between('update public.events e set', 'from _cruise_move m');
    expect(upd).toMatch(/'by', 'migration:99991796899616'/);
    expect(upd).toMatch(/'previous', e\.field_provenance -> 'event_type'/);
  });

  it('every postcondition raises', () => {
    const verify = between('do $verify$', '$verify$;');
    for (const p of ['P1', 'P2', 'P3', 'P3b', 'P4', 'P5']) {
      expect(verify).toMatch(new RegExp(`raise exception '${p} failed`));
    }
    expect(verify).toMatch(/if v_scope > 0 and v_keep = 0 then/);
    expect(verify).not.toMatch(/where false|if \(?false\)? then/i);
  });
});
