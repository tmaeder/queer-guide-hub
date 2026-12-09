import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guard for the SaferMix + SONAR Berlin comparison pass. Assertions run against
// the migration with comment lines stripped: the header quotes the refused
// aliases and the source's own errors, so the raw file would satisfy checks
// whose statements had been deleted.
const MIGRATION = '99991796801876_safermix_sonar_glossary_pass.sql';
const raw = readFileSync(join(process.cwd(), 'supabase/migrations', MIGRATION), 'utf8');
const sql = raw
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

const slice = (from: string, to: string) => {
  const s = sql.indexOf(from);
  const e = sql.indexOf(to, s + from.length);
  expect(s).toBeGreaterThan(-1);
  expect(e).toBeGreaterThan(s);
  return sql.slice(s, e);
};

const TIMING = [
  'ghb',
  'mdma',
  'ketamine',
  'cocaine',
  'amphetamine',
  'mephedrone',
  '2c-b',
  'lsd',
  'psilocybin',
  'cannabis',
  'methamphetamine',
  'dmt',
  'poppers',
  'nitrous-oxide',
];

describe('safermix/sonar glossary pass', () => {
  it('appends timing sections and never overwrites a body', () => {
    const block = slice('insert into _timing', 'update unified_tags u');
    for (const slug of TIMING) expect(block).toContain(`('${slug}', '<h2>Timing</h2>`);
    const upd = slice('update unified_tags u', 'insert into unified_tags (');
    expect(upd).toContain('u.long_description || t.body');
    expect(upd).toContain("not ilike '%<h2>Timing</h2>%'");
  });

  it('adds no milligram doses or a fixed water rule', () => {
    const block = slice('insert into _timing', 'update unified_tags u');
    expect(block).not.toMatch(/\d\s*mg\b/i);
    expect(block).not.toMatch(/litre|liter|0[.,]5\s*l\b/i);
  });

  it('merges both duplicate pairs through merge_tag_concept', () => {
    const merge = slice('do $merge$', '$merge$;');
    expect(merge).toContain("('the-come-down','comedown')");
    expect(merge).toContain("('mixing-substances','polydrug-use')");
    expect(merge).toContain('public.merge_tag_concept(v_tgt, v_src');
    // the redirect sequence is realigned before the merge trigger inserts into it
    const seq = sql.indexOf("setval('public.tag_slug_redirects_id_seq'");
    expect(seq).toBeGreaterThan(-1);
    expect(seq).toBeLessThan(sql.indexOf('do $merge$'));
    // the loser's primary is demoted first, or the inherited row hits one_primary_per_tag
    expect(merge.indexOf('is_primary = false')).toBeLessThan(merge.indexOf('merge_tag_concept'));
  });

  it('creates hearing-protection unpublished on all three category representations', () => {
    const ins = slice("select 'Hearing Protection'", 'insert into tag_category_assignments');
    expect(ins).toContain("'active', false, true, false, false, 0, 'utility'");
    expect(sql).toMatch(/insert into tag_category_assignments[\s\S]*?slug = 'hearing-protection'/);
  });

  it('approves only the vetted aliases and refuses ordinary words', () => {
    const aliases = slice('insert into _new_aliases', 'insert into tag_aliases');
    for (const refused of ['snappers', 'mandy', 'charlie', 'snow', 'nexus', 'venus', 'tusi'])
      expect(aliases).not.toContain(`'${refused}'`);
    const verify = slice('do $verify$', '$verify$;');
    expect(verify).toMatch(/if v <> 0 then raise exception 'P6 failed/);
    expect(verify).toMatch(/if v <> 0 then raise exception 'P5 failed/);
  });

  it('warns about HIV boosters on chemsex and antiretroviral, and imports no 48-hour PEP window', () => {
    const c = slice("where slug = 'chemsex'", ';');
    expect(sql).toContain('<h2>HIV medicines and party drugs</h2>');
    expect(c).toContain("not ilike '%HIV medicines and party drugs%'");
    expect(sql).toMatch(/where slug = 'antiretroviral' and status = 'active'/);
    expect(sql).not.toMatch(/48 hours|48 Stunden/);
  });

  it('postconditions are hard and count the reached state', () => {
    const verify = slice('do $verify$', '$verify$;');
    // assert the CONDITION, not only the raise: `if false then raise ...` keeps the text
    const conds: Array<[string, number]> = [
      ['P1', 14],
      ['P2', 14],
      ['P3', 2],
      ['P4', 1],
      ['P5', 0],
      ['P5b', 0],
      ['P6', 0],
      ['P7', 0],
    ];
    for (const [p, n] of conds)
      expect(verify).toMatch(new RegExp(`if v <> ${n} then raise exception '${p} failed`));
    expect(verify).not.toMatch(/where false|if \(false\)/i);
  });
});
