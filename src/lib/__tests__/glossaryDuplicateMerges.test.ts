import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guard for the glossary duplicate-merge pass. Assertions run against the
// migration with `--` comment lines stripped, because the header names every
// pair it refuses to merge; a check over the raw file would be satisfied by the
// header alone.
const MIGRATION = '99991797550007_glossary_duplicate_merges.sql';

const raw = readFileSync(join(process.cwd(), 'supabase/migrations', MIGRATION), 'utf8');
const sql = raw
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

const slice = (from: string, to: string) => {
  const start = sql.indexOf(from);
  const end = sql.indexOf(to, start + from.length);
  expect(start, `missing ${from}`).toBeGreaterThan(-1);
  expect(end, `missing ${to}`).toBeGreaterThan(start);
  return sql.slice(start, end);
};

const pairs = slice('insert into _dup_pairs', 'delete from tag_aliases');
const verify = sql.slice(sql.indexOf('do $verify$'));

const PAIRS: Array<[string, string]> = [
  ['cock-ball-torture-cbt', 'cock-and-ball-torture'],
  ['enema-play', 'enemas'],
  ['anal-fisting', 'fisting'],
  ['anal-fingering', 'fingering'],
  ['erectile-dysfunction-ed', 'erectile-dysfunction'],
  ['antiretroviral-therapy-art', 'antiretroviral-therapy'],
  ['pansexual-flag', 'pansexual-pride-flag'],
  ['bear-flag', 'bear-brotherhood-flag'],
  ['bear-flag-gay-culture', 'bear-brotherhood-flag'],
  ['herpes-simplex-virus', 'herpes'],
];

// Different concepts that look alike. None may appear as a merge source.
const KEPT = [
  'chastity',
  'chastity-cage',
  'chastity-belt',
  'piss-play',
  'golden-shower',
  'algolagnia',
  'douche',
  'antiretroviral',
  'genital-herpes',
  'rainbow-flag',
  'adult-baby',
  'diaper-lover',
];

describe('glossary duplicate merges', () => {
  it('merges exactly the ten named pairs, loser into winner', () => {
    for (const [src, tgt] of PAIRS) expect(pairs).toContain(`('${src}', '${tgt}')`);
    expect(pairs.match(/\('[a-z-]+', '[a-z-]+'\)/g)?.length).toBe(PAIRS.length);
  });

  it('never merges a row that is a different concept', () => {
    for (const slug of KEPT) expect(pairs).not.toContain(`('${slug}',`);
  });

  it('moves the losers aliases before merging', () => {
    const move = sql.indexOf('update tag_aliases a\nset canonical_tag_id = w.id');
    const merge = sql.indexOf('perform public.merge_tag_concept(');
    expect(move).toBeGreaterThan(-1);
    expect(merge).toBeGreaterThan(move);
  });

  it('demotes the losers primary category row before each merge', () => {
    const loop = slice('do $merge$', '$merge$;');
    expect(loop.indexOf('set is_primary = false')).toBeGreaterThan(-1);
    expect(loop.indexOf('set is_primary = false')).toBeLessThan(loop.indexOf('merge_tag_concept('));
  });

  it('carries the loser facts onto the winners before merging', () => {
    const merge = sql.indexOf('do $merge$');
    for (const needle of [
      'never be combined with poppers',
      '(U=U)',
      'flag of California',
      "l.slug = 'cock-ball-torture-cbt'",
    ]) {
      const at = sql.indexOf(needle);
      expect(at, needle).toBeGreaterThan(-1);
      expect(at, needle).toBeLessThan(merge);
    }
  });

  it('keeps S/M unapproved when moving it to sadomasochism', () => {
    expect(sql).toMatch(/s\.slug = 'sadomasochism'[\s\S]*a\.alias_slug = 'sm'/);
    expect(sql).not.toMatch(/alias_slug = 'sm'[^;]*review_status = 'approved'/);
    expect(sql).toMatch(/and a\.alias_slug = 'sm' and a\.canonical_tag_id = g\.id;/);
    expect(sql).not.toMatch(/\band false\b|\bwhere false\b/);
  });

  it('raises the statement timeout for the slow merges', () => {
    expect(sql).toMatch(/^set local statement_timeout = '30min';/m);
  });

  it('asserts the reached state with positive counts', () => {
    expect(verify).toMatch(/if v_n <> 10 then\s+raise exception 'postcondition A/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'postcondition B/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'postcondition C/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'postcondition D/);
    expect(verify).toMatch(/if v_n <> 4 then\s+raise exception 'postcondition E/);
    expect(verify).toMatch(/if v_n <> 1 then\s+raise exception 'postcondition F/);
    expect(verify).toMatch(
      /glossary-duplicate-merges%';\s+if v_bad <> 0 then\s+raise exception 'postcondition G/,
    );
    expect(verify).not.toMatch(/where false/);
  });
});
