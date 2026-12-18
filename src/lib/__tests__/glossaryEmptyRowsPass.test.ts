import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guard for the empty-glossary-rows pass: one definitions migration and six merge
// migrations (docs/audits/2026-12-18-empty-glossary-rows.md). Assertions run
// against the SQL with `--` comment lines stripped, because the headers name the
// rows they refuse to merge; a check over the raw file would be satisfied by the
// header alone.
const DIR = join(process.cwd(), 'supabase/migrations');
const DEFINITIONS = '99991797572536_glossary_empty_rows_definitions.sql';
const MERGES = readdirSync(DIR)
  .filter((f) => /^99991797572\d{3}_glossary_empty_rows_merges_\d\.sql$/.test(f))
  .sort();

const strip = (raw: string) =>
  raw
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');
const read = (f: string) => strip(readFileSync(join(DIR, f), 'utf8'));

const pairsOf = (sql: string): Array<[string, string]> => {
  const start = sql.indexOf('insert into _pairs (src, tgt) values');
  const end = sql.indexOf(';', start);
  expect(start, 'missing pair list').toBeGreaterThan(-1);
  return [...sql.slice(start, end).matchAll(/\('([a-z0-9-]+)', '([a-z0-9-]+)'\)/g)].map(
    (m) => [m[1], m[2]] as [string, string],
  );
};

const merges = MERGES.map((f) => ({ f, sql: read(f) }));
const allPairs = merges.flatMap(({ sql }) => pairsOf(sql));
const defs = read(DEFINITIONS);
const defSlugs = [...defs.matchAll(/^\('([a-z0-9-]+)',$/gm)].map((m) => m[1]);

// Rows whose tagged content a merge would mis-tag. None may be a merge source.
const LEFT = ['aggression', '1950s-household', 'corporal-punishment', 'interrogation', 'gloves'];

describe('empty glossary rows: definitions', () => {
  it('defines 32 distinct rows', () => {
    expect(defSlugs).toHaveLength(32);
    expect(new Set(defSlugs).size).toBe(32);
  });

  it('writes only where the description is empty, and only description and summary', () => {
    const update = defs.slice(
      defs.indexOf('update unified_tags t set'),
      defs.indexOf('do $verify$'),
    );
    expect(update).toMatch(/and coalesce\(btrim\(t\.description\), ''\) = ''/);
    expect(update).toMatch(
      /short_description = coalesce\(nullif\(btrim\(t\.short_description\), ''\), d\.summ\)/,
    );
    expect(update).not.toMatch(/seo_indexable|publication_role|long_description|category/);
  });

  it('declares an actor so human-reviewed rows can be written', () => {
    expect(defs).toMatch(
      /set_config\('app\.actor', 'migration:99991797572536_glossary_empty_rows_definitions', true\)/,
    );
  });

  it('defines the three rows that merges target', () => {
    for (const slug of ['interrogation-play', 'big-toys', 'futomomo'])
      expect(defSlugs).toContain(slug);
  });

  it('does not define affectionate-cruelty', () => {
    expect(defSlugs).not.toContain('affectionate-cruelty');
  });

  it('runs before every merge file', () => {
    for (const { f } of merges) expect(f > DEFINITIONS, f).toBe(true);
  });
});

describe('empty glossary rows: merges', () => {
  it('splits 130 pairs into six files of at most 25', () => {
    expect(merges).toHaveLength(6);
    for (const { f, sql } of merges) expect(pairsOf(sql).length, f).toBeLessThanOrEqual(25);
    expect(allPairs).toHaveLength(130);
  });

  it('merges each source once, never into itself, and never a defined row', () => {
    const srcs = allPairs.map(([s]) => s);
    expect(new Set(srcs).size).toBe(srcs.length);
    for (const [s, t] of allPairs) expect(s).not.toBe(t);
    for (const s of srcs) expect(defSlugs).not.toContain(s);
  });

  it('never merges a row whose content would be mis-tagged', () => {
    const srcs = allPairs.map(([s]) => s);
    for (const s of LEFT) expect(srcs).not.toContain(s);
  });

  it('sends the corrected pairs to the right targets', () => {
    expect(allPairs).toContainEqual(['duck-bill', 'fisting']);
    expect(allPairs).toContainEqual(['frogtie', 'futomomo']);
    expect(allPairs).not.toContainEqual(['caging-confinement', 'cage']);
    expect(allPairs.map(([s]) => s)).not.toContain('caging-confinement');
  });

  for (const { f, sql } of merges) {
    describe(f, () => {
      it('raises the timeout and declares an actor naming this file', () => {
        const ver = f.slice(0, 14);
        expect(sql).toMatch(/set local statement_timeout = '30min';/);
        expect(sql).toContain(
          `set_config('app.actor', 'migration:${f.replace(/\.sql$/, '')}', true)`,
        );
        expect(sql).toContain(
          `perform public.merge_tag_concept(v_tgt, v_src, 'migration:${ver}', 'glossary-empty-rows-2026-12-18');`,
        );
      });

      it('demotes the loser primary category row before merging', () => {
        const loop = sql.slice(sql.indexOf('do $merge$'), sql.indexOf('$merge$;'));
        const demote = loop.indexOf(
          'update tag_category_assignments set is_primary = false where tag_id = v_src and is_primary;',
        );
        expect(demote).toBeGreaterThan(-1);
        expect(demote).toBeLessThan(loop.indexOf('perform public.merge_tag_concept'));
      });

      it('deletes unreviewed aliases on the losers before moving the rest', () => {
        const del = sql.indexOf("and a.review_status = 'auto';");
        const move = sql.indexOf('update tag_aliases a\nset canonical_tag_id = w.id');
        expect(del).toBeGreaterThan(-1);
        expect(move).toBeGreaterThan(del);
        expect(move).toBeLessThan(sql.indexOf('do $merge$'));
      });

      it('drops loser broader edges that would close a cycle, before merging', () => {
        // Parts 1 and 2 applied before this guard existed; part 3 aborted on
        // nipple-piercing -> piercings becoming body-modification -> piercings.
        if (f < '99991797572539') return;
        const loop = sql.slice(sql.indexOf('do $merge$'), sql.indexOf('$merge$;'));
        const merge = loop.indexOf('perform public.merge_tag_concept');
        const out = loop.indexOf('and d.source_tag_id = v_src\n      and d.target_tag_id <> v_tgt');
        const inc = loop.indexOf('and d.target_tag_id = v_src\n      and d.source_tag_id <> v_tgt');
        expect(out, 'outgoing guard').toBeGreaterThan(-1);
        expect(inc, 'incoming guard').toBeGreaterThan(-1);
        expect(out).toBeLessThan(merge);
        expect(inc).toBeLessThan(merge);
        expect(loop).toMatch(/select 1 from up where up\.id = v_tgt\);/);
        expect(loop).toMatch(/select 1 from up where up\.id = d\.source_tag_id\);/);
        // r is the loop record; an edge alias named r would shadow it (42703).
        expect(loop).not.toMatch(/tag_relations r\b/);
      });

      it('realigns the redirect sequence before merging', () => {
        const seq = sql.indexOf("select setval('public.tag_slug_redirects_id_seq'");
        expect(seq).toBeGreaterThan(-1);
        expect(seq).toBeLessThan(sql.indexOf('do $merge$'));
      });

      it('moves merge chains and redirects off the merged rows after merging', () => {
        const after = sql.slice(sql.indexOf('$merge$;'));
        expect(after).toMatch(
          /update unified_tags m\nset merged_into_id = w\.id[\s\S]*?where m\.merged_into_id = l\.id;/,
        );
        expect(after).toMatch(
          /update tag_slug_redirects r\nset tag_id = w\.id[\s\S]*?where r\.tag_id = l\.id;/,
        );
      });

      it('asserts every postcondition as an absence that raises', () => {
        const verify = sql.slice(sql.indexOf('do $verify$'));
        for (const k of ['A', 'A2', 'B', 'C', 'D', 'E', 'F', 'H']) {
          expect(verify).toMatch(
            new RegExp(`if v_bad <> 0 then\\n    raise exception 'postcondition ${k}:`),
          );
        }
        expect(verify).not.toMatch(/v_bad <> [1-9]/);
        expect(verify).not.toMatch(/where false|if false|v_bad < 0/);
      });

      it('names the five unmerged rows in postcondition H', () => {
        const start = sql.lastIndexOf(
          'select count(*) into v_bad\n  from unified_tags\n  where slug in (',
        );
        expect(start).toBeGreaterThan(-1);
        const h = sql.slice(start, sql.indexOf("raise exception 'postcondition H:", start));
        for (const s of LEFT) expect(h).toContain(`'${s}'`);
        expect(h).toContain("deprecation_reason ilike '%glossary-empty-rows%'");
      });
    });
  }

  it('sets every minted ordinary-word alias back to unreviewed', () => {
    const DOWN = [
      'blushing',
      'kicking',
      'librarians',
      'military-interrogation',
      'deprivation',
      'dunking',
      'ice-cubes',
      'ashtray',
      'hot-oil-massages',
      'medieval-devices',
      'duck-bill',
      'big-tits',
      'electrostimulation',
    ];
    for (const slug of DOWN) {
      const owner = merges.find(({ sql }) => pairsOf(sql).some(([s]) => s === slug));
      expect(owner, slug).toBeDefined();
      const sql = owner!.sql;
      const update = sql.slice(sql.indexOf("update tag_aliases\nset review_status = 'auto'"));
      expect(update.slice(0, update.indexOf(';')), slug).toContain(`'${slug}'`);
      expect(sql, slug).toMatch(/raise exception 'postcondition G:/);
    }
  });
});
