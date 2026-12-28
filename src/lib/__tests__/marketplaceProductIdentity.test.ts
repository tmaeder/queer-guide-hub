import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * A similar title is not the same product: ~1,090 products waited as the
 * duplicate of another one, and commits wrote one product over another
 * (2026-12-28). The verdict runs for real; the patches are checked in the SQL
 * with comment lines stripped.
 */
const root = join(__dirname, '../../..');
const dir = join(root, 'supabase/migrations');
const file = readdirSync(dir).find((f) => f.endsWith('_marketplace_product_identity.sql'))!;
const sql = readFileSync(join(dir, file), 'utf8')
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const fn = (name: string) => {
  const start = sql.indexOf(`create or replace function api_private.${name}(`);
  return sql.slice(start, sql.indexOf('$fn$;', start) + 5);
};

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create schema api_private;
    create function public.dedup_despace(t text) returns text language sql immutable
      as $$ select regexp_replace(lower(t), '[^a-z0-9]+', '', 'g') $$;`);
  await db.exec(fn('marketplace_url_key'));
  await db.exec(fn('marketplace_product_verdict'));
}, 60_000);
afterAll(() => db?.close());

type Side = [source: string | null, id: string | null, url: string | null, title: string | null];
const verdict = async (a: Side, b: Side) =>
  (
    await db.query<{ v: string }>(
      'select api_private.marketplace_product_verdict($1,$2,$3,$4,$5,$6,$7,$8) v',
      [...a, ...b],
    )
  ).rows[0].v;

describe('marketplace_product_verdict', () => {
  const cases: [string, Side, Side, string][] = [
    [
      'another colour',
      ['fetchshop', '1', 'https://fetchshop.co.uk/products/jock-navy', 'GYM Jockstrap Navy'],
      ['fetchshop', '2', 'https://fetchshop.co.uk/products/jock-army', 'GYM Jockstrap Army'],
      'distinct',
    ],
    [
      'the same page under a re-issued id, with and without www',
      ['automicgold', '1', 'https://www.automicgold.com/products/ring', 'Ring'],
      ['automicgold', '2', 'https://automicgold.com/products/ring/?variant=3', 'Diamond Ring'],
      'same',
    ],
    [
      'the same page under locale and collection paths',
      ['np', '1', 'https://store.x.com/en-ch/products/cap', 'Cap'],
      ['np', '2', 'https://store.x.com/collections/hats/products/cap', 'Cap SS20'],
      'same',
    ],
    [
      'the same id after a rename',
      ['a', '1', 'https://a.com/x', 'X'],
      ['a', '1', 'https://a.com/y', 'Y'],
      'same',
    ],
    [
      'same title on another page: left to the existing rules',
      ['queerlit', '1', 'https://www.queerlit.co.uk/products/antiquity-1', 'Antiquity'],
      ['queerlit', '2', 'https://www.queerlit.co.uk/products/antiquity', 'Antiquity'],
      'unknown',
    ],
    [
      'two shops',
      ['a', '1', 'https://a.com/products/x', 'X one'],
      ['b', '2', 'https://b.com/products/y', 'X two'],
      'unknown',
    ],
    [
      'a shop front',
      ['a', '1', 'https://a.com/', 'X one'],
      ['a', '2', 'https://www.a.com', 'X two'],
      'unknown',
    ],
    [
      'a missing link',
      ['a', '1', null, 'X one'],
      ['a', '2', 'https://a.com/y', 'X two'],
      'unknown',
    ],
  ];
  it.each(cases)('%s', async (_name, a, b, expected) => {
    expect(await verdict(a, b)).toBe(expected);
    expect(await verdict(b, a)).toBe(expected);
  });
});

describe('where the verdict is used', () => {
  it('both commit functions ask which listing they may write to', () => {
    expect(sql).toContain("'v_existing_id := api_private.marketplace_commit_match(v_row.id);'");
    expect(sql).toContain("'public.commit_marketplace_staging_batch(integer,uuid)'");
    expect(sql).toContain("'public.commit_marketplace_staging_item(uuid,text)'");
    expect(fn('marketplace_commit_match')).toMatch(
      /= 'distinct'[\s\S]*then null else s\.dedup_match_id end/,
    );
  });

  it('a separated row is re-checked, never committed or approved by the job', () => {
    const update = sql.slice(sql.indexOf("dedup_status = 'unique', dedup_match_id = null"));
    expect(update.slice(0, update.indexOf(';'))).toContain("m.grp = 'separate'");
    expect(sql).toContain("when m.grp = 'separate' then 'pending'");
    expect(sql).toContain(
      "from _mss where grp in ('inherit','legacy_true','reclassified','staff_approved');",
    );
    expect(sql).not.toMatch(/grp in \([^)]*'separate'/);
  });

  it("only a person's latest decision counts as approval", () => {
    expect(sql).toMatch(/order by d\.decided_at desc limit 1\) = 'approve' then 'staff_approved'/);
  });

  it('pipeline-deduplicate asks before it decides and leaves the row pending on a failed read', () => {
    const src = readFileSync(
      join(root, 'supabase/functions/pipeline-deduplicate/index.ts'),
      'utf8',
    );
    const ask = src.indexOf("supabase.rpc('marketplace_match_verdicts'");
    expect(ask).toBeGreaterThan(0);
    expect(ask).toBeLessThan(src.indexOf('const verdict = decideCandidate(cfg, raws, guardCtx)'));
    expect(src.slice(ask, ask + 420)).toMatch(
      /if \(error \|\| !data\)[\s\S]*hardFailures\+\+\s+continue/,
    );
  });
});

describe('repair of overwritten listings', () => {
  const repair = readFileSync(
    join(
      dir,
      readdirSync(dir).find((f) => f.endsWith('_marketplace_overwrite_repair.sql'))!,
    ),
    'utf8',
  );

  it('restores only a listing that still shows what the wrong commit wrote', () => {
    expect(repair).toContain('where a.shown_title = a.title');
    expect(repair).toContain('and l.title = r.overwritten_title and l.duplicate_of_id is null');
  });

  it('gives a displaced product a listing only if it has none and passed relevance', () => {
    expect(repair).toContain('o.source_type = a.src and o.source_entity_id = a.eid');
    expect(repair).toContain(`s.classification_result @> '{"lgbti_relevant":true}'::jsonb`);
  });

  it('restores before it commits, and never runs from the migration itself', () => {
    const run = repair.slice(
      repair.indexOf('function api_private.run_marketplace_overwrite_repairs'),
    );
    expect(run.indexOf('update public.marketplace_listings')).toBeLessThan(
      run.indexOf('commit_marketplace_staging_batch('),
    );
    expect(repair).not.toMatch(/select\s+api_private\.(run|prepare)_marketplace_overwrite/);
  });
});
