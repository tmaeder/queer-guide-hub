import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Guards 99991797668862: stranded event sources are not blindly moved. A merge
// that joined two different instants was two showtimes, so it is un-merged
// instead; only same-instant (or same-date midnight-placeholder) merges move
// their sources. Audited merges are left to unmerge_entities.
const sql = readFileSync(
  'supabase/migrations/99991797668862_event_sources_stranded_reparent.sql',
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

const unmerge = sql.slice(sql.indexOf('with wrong as'), sql.indexOf('with recursive chain'));
const move = sql.slice(sql.indexOf('with recursive chain'), sql.indexOf('do $verify$'));

describe('stranded event sources', () => {
  it('un-merges only different-instant merges', () => {
    expect(unmerge).toContain('e.start_date <> k.start_date');
    expect(unmerge).toMatch(/and not \(\(e\.start_date at time zone 'UTC'\)::date = /);
    expect(unmerge).toContain("::time = '00:00'");
    expect(unmerge).toContain('update public.events e set duplicate_of_id = null from wrong');
  });

  it('never un-merges an audited merge', () => {
    expect(unmerge).toMatch(
      /where not exists \(select 1 from public\.entity_merge_audit a\s+where a\.entity_type = 'event' and a\.drop_id = e\.id\)/,
    );
  });

  it('un-merges before moving, and moves only onto a survivor it logged', () => {
    expect(sql.indexOf('with wrong as')).toBeLessThan(sql.indexOf('with recursive chain'));
    expect(move).toMatch(
      /join public\.events p on p\.id = c\.nxt\s+where p\.duplicate_of_id is null/,
    );
    expect(move).toContain('insert into api_private.event_source_reparent_log');
    expect(move).toContain('from logged l where s.id = l.source_id');
  });

  it('fails the migration if any source is left on a merged event', () => {
    expect(sql).toMatch(/if n <> 0 then\s+raise exception 'P1 failed/);
  });
});
