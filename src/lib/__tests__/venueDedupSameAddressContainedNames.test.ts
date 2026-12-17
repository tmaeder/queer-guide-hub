import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

// Guards 99991797489876: the venue dedup sweep gains a same-address generator for
// pairs whose names differ by a word ("Outside Leisure" / "Outside Sauna", Belfast),
// routed to human review only, and the Belfast pair is merged.

const MIGRATION = '99991797489876_venue_dedup_same_address_contained_names';
// The latest full restatement of api_private.run_dedup_truth_sweep in the repo.
const SWEEP_BASE = '20261211202617_duplicate_indexed_anchor_reads';

const dir = resolve(__dirname, '../../../supabase/migrations');
const raw = readFileSync(resolve(dir, `${MIGRATION}.sql`), 'utf8');
const sql = raw
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

const block = (open: string, close: string) => {
  const s = sql.indexOf(open);
  const e = sql.indexOf(close, s);
  expect(s, `${open} present`).toBeGreaterThanOrEqual(0);
  expect(e, `${close} present`).toBeGreaterThan(s);
  return sql.slice(s, e + close.length);
};

const patch = block('do $patch$', 'end $patch$;');
const merge = block('do $merge$', 'end $merge$;');
const verify = block('do $verify$', 'end $verify$;');

describe('same-address generator', () => {
  const k4 = patch.slice(patch.indexOf('$k4$'), patch.lastIndexOf('$k4$'));

  it('requires the same city, house number and a contained street key', () => {
    expect(k4).toContain('a.city_id=b.city_id');
    expect(k4).toContain('a.house_number=b.house_number');
    expect(k4).toContain('least(length(a.street_key),length(b.street_key))>=6');
    expect(k4).toContain(
      '(position(a.street_key in b.street_key)>0 or position(b.street_key in a.street_key)>0)',
    );
  });

  it('requires one name to contain the other, on a real word, in the same category', () => {
    expect(k4).toContain('(a.core_tokens<@b.core_tokens or b.core_tokens<@a.core_tokens)');
    expect(k4).toMatch(/length\(t\)>=3 and t=any\(b\.core_tokens\)/);
    expect(k4).toMatch(
      /v\.category from public\.venues v where v\.id=a\.entity_id\)=\(select v\.category/,
    );
  });

  it('only adds pairs the name generators cannot produce', () => {
    expect(k4).toContain('a.name_key<>b.name_key and a.core_tokens<>b.core_tokens');
  });
});

describe('routing', () => {
  it('labels the pairs with their own reason and never auto-merges them', () => {
    expect(patch).toContain(
      "when a.name_key<>b.name_key and a.core_tokens<>b.core_tokens then 'same_address_name_contained'",
    );
    expect(patch).toContain(
      "(reason<>'same_address_name_contained' and api_private.venue_pair_auto_eligible(aid,bid,reason)) is_auto",
    );
  });

  it('aborts on an anchor found zero or several times instead of guessing', () => {
    expect((patch.match(/if v_n <> 1 or [^\n]*<> 1 then\s+raise exception/g) ?? []).length).toBe(3);
  });

  it('applies cleanly to the current sweep definition in the repo', async () => {
    const base = readFileSync(resolve(dir, `${SWEEP_BASE}.sql`), 'utf8');
    const start = base.indexOf('CREATE OR REPLACE FUNCTION api_private.run_dedup_truth_sweep');
    const bodyStart = base.indexOf('AS $function$', start) + 'AS $function$'.length;
    const end = base.indexOf('$function$', bodyStart) + '$function$'.length;
    const src = base.slice(start, end);

    const sim = patch
      .replace('v_src  := pg_get_functiondef(v_fn);', "v_src := current_setting('sim.src');")
      .replace('execute v_new;', "perform set_config('sim.out', v_new, false);")
      .replace(/v_fn\s+constant regprocedure[^;]*;/, '');
    const db = new PGlite();
    await db.query("select set_config('sim.src', $1, false)", [src]);
    await db.exec(sim);
    const out = (await db.query<{ o: string }>("select current_setting('sim.out') o")).rows[0].o;

    const OPEN = "when 'venue' then $q$";
    const venueBranch = (t: string) => {
      const s = t.indexOf(OPEN);
      return t.slice(s, t.indexOf('$q$', s + OPEN.length) + 3);
    };
    const venue = venueBranch(out);
    expect(venue).toContain('a.house_number=b.house_number and a.entity_id<>b.entity_id');
    expect(
      venue.indexOf('a.house_number=b.house_number and a.entity_id<>b.entity_id'),
    ).toBeLessThan(venue.indexOf('a.country_id=b.country_id'));
    expect(venue).toContain("then 'same_address_name_contained'");
    expect(venue).toContain("(reason<>'same_address_name_contained' and");
    // Nothing outside the venue branch moved.
    expect(out.replace(venue, '')).toBe(src.replace(venueBranch(src), ''));
  }, 30_000);
});

describe('Belfast merge', () => {
  it('keeps Outside Leisure and folds Outside Sauna in through the reversible core', () => {
    expect(merge).toContain("v_keep constant uuid := 'a1904e66-aaeb-4bda-9c81-eb38b2a34173'");
    expect(merge).toContain("v_drop constant uuid := 'b20ffeb7-db63-4919-809c-7d3426ea4661'");
    expect(merge).toContain('perform public._venue_merge_core(v_keep, v_drop, null)');
  });

  it('copies the phone only when the keeper has none', () => {
    expect(merge).toMatch(
      /if nullif\(btrim\(k\.phone\), ''\) is null and nullif\(btrim\(d\.phone\), ''\) is not null then\s+update public\.venues set phone = d\.phone/,
    );
  });

  it('skips rather than fails when the pair is no longer two live rows', () => {
    expect(merge).toMatch(/merge skipped';\s+return;/);
  });
});

describe('postconditions', () => {
  it('raise on each failure', () => {
    for (const p of ['P1', 'P2', 'P3', 'P4']) {
      expect(verify).toMatch(new RegExp(`raise exception '${p} failed`));
    }
    expect(verify).toContain('duplicate_of_id is null and closed_at is null) = 2 then');
  });
});
