import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { i18nWriteProblems } from '../../../scripts/lib/i18n-write-signals.mjs';

// Guards `99991797071187`: machine translations are merged into <table>.<field>_i18n by ONE SQL
// statement. applySuggestion used to read the object, set a locale in JS and write the whole
// object back, so two locales landing together erased one another (22% of cities.name_i18n
// writes on 2026-12-12).
const MIGRATION = '99991797071187_i18n_translation_atomic_merge.sql';
const raw = readFileSync(join(process.cwd(), 'supabase/migrations', MIGRATION), 'utf8');
const sql = raw
  .split('\n')
  .filter((line) => !/^\s*--/.test(line))
  .join('\n');
const ts = readFileSync(
  join(process.cwd(), 'supabase/functions/_shared/ai-suggestions.ts'),
  'utf8',
);
const migrationsDirectory = join(process.cwd(), 'supabase/migrations');
const tourMigration = readdirSync(migrationsDirectory).find((name) =>
  name.endsWith('_trips_tours_presentation_schema.sql'),
)!;
const currentMergeSql = readFileSync(join(migrationsDirectory, tourMigration), 'utf8');

const sqlPairs = (): string[] => {
  const values = currentMergeSql.slice(
    currentMergeSql.indexOf('from (values'),
    currentMergeSql.indexOf(') as a(tbl, fld)'),
  );
  return [...values.matchAll(/\('([a-z_]+)', '([a-z_]+)'\)/g)].map((m) => `${m[1]}.${m[2]}`).sort();
};

const tsPairs = (): string[] => {
  const block = ts.slice(
    ts.indexOf('const TRANSLATION_FIELDS'),
    ts.indexOf('}', ts.indexOf('const TRANSLATION_FIELDS')),
  );
  const pairs: string[] = [];
  for (const m of block.matchAll(/(\w+): new Set\(\[([^\]]*)\]\)/g)) {
    for (const f of m[2].matchAll(/'(\w+)'/g)) pairs.push(`${m[1]}.${f[1]}`);
  }
  return pairs.sort();
};

describe('merge_i18n_translation', () => {
  it('allows exactly the (table, field) pairs applySuggestion allows', () => {
    const fromTs = tsPairs();
    // Positive control: an empty parse on both sides would also compare equal.
    expect(fromTs.length).toBeGreaterThanOrEqual(15);
    expect(sqlPairs()).toEqual(fromTs);
  });

  it('merges in one UPDATE and skips a value that is already there', () => {
    expect(sql).toContain('|| jsonb_build_object($1::text, $2::text)');
    expect(sql).toContain('and (%2$I ->> $1) is distinct from $2');
    expect(sql).toMatch(/get diagnostics v_n = row_count;/);
  });

  it('refuses an unlisted pair or a malformed locale before any dynamic SQL', () => {
    const update = sql.indexOf("'update public.%1$I");
    expect(sql.indexOf('does not support i18n field')).toBeLessThan(update);
    expect(sql.indexOf('invalid locale')).toBeLessThan(update);
  });

  it('is executable by service_role only', () => {
    expect(sql).toContain('from public, anon, authenticated;');
    expect(sql).toContain('to service_role;');
    expect(sql).toContain('security invoker');
  });
});

describe('applySuggestion translation path', () => {
  const branch = ts.slice(ts.indexOf("case 'translation': {"), ts.indexOf("case 'description': {"));

  it('writes through the rpc and never reads or updates the table itself', () => {
    expect(branch).toContain("client.rpc('merge_i18n_translation'");
    expect(branch).not.toMatch(/\.from\(/);
    expect(branch).not.toMatch(/\.\.\.current/);
  });

  it('treats a missing row as an error', () => {
    expect(branch).toContain("if (data === 'not_found')");
  });
});

describe('marketplace i18n writers', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
  const fn = sql.slice(sql.indexOf('create or replace function public.merge_listing_i18n'));

  it('merge_listing_i18n merges a patch and sets text and updated_at in one statement', () => {
    expect(fn).toContain(
      "then title_i18n else '{}'::jsonb end\n                        || p_patch",
    );
    expect(fn).toContain('title = coalesce(p_text, title)');
    expect(fn).toContain('description = coalesce(p_text, description)');
    expect(fn).toContain('updated_at = case when p_touch then now() else updated_at end');
    expect(fn).toContain("raise exception 'merge_listing_i18n: unsupported field %'");
    expect(fn).toContain('from public, anon, authenticated;');
  });

  it('neither function writes an *_i18n object back from a stale read', () => {
    for (const p of [
      'supabase/functions/marketplace-translate/index.ts',
      'supabase/functions/marketplace-description-enhance/index.ts',
    ]) {
      const src = read(p);
      expect(src, p).toContain('mergeListingI18n(supabase');
      expect(src, p).not.toMatch(/\.update\(\{[^}]*_i18n/);
      expect(src, p).not.toMatch(
        /\.\.\.\(\(row\.description_i18n|\.\.\.\(\(chunk\[idx\]\.title_i18n/,
      );
    }
  });

  it('the description writer touches updated_at only where it changes the text', () => {
    const src = read('supabase/functions/marketplace-description-enhance/index.ts');
    expect(src.match(/touch: true/g)?.length).toBe(2);
    const miss = src.slice(
      src.indexOf('recoveryMisses++'),
      src.indexOf('continue', src.indexOf('recoveryMisses++')),
    );
    expect(miss).not.toContain('touch: true');
  });
});

describe('i18n_write_signals sentinel', () => {
  const fn = sql.slice(
    sql.indexOf('create or replace function public.i18n_write_signals'),
    sql.indexOf('do $verify$'),
  );

  it('counts only writes that add one key AND drop another', () => {
    expect(fn).toContain('count(*) filter (where added and dropped) as add_and_drop');
    expect(fn).toContain("r.actor_kind = 'system'");
    expect(fn).toContain("r.created_at > now() - interval '6 hours'");
    expect(fn).toContain(
      'revoke all on function public.i18n_write_signals() from public, anon, authenticated;',
    );
  });

  it('fails on any lost update and names the columns', () => {
    const r = i18nWriteProblems({
      probe_ok: true,
      window_hours: 6,
      writes: 10,
      add_and_drop: 2,
      by_column: [
        { column: 'cities.name_i18n', writes: 6, add_and_drop: 2 },
        { column: 'events.title_i18n', writes: 4, add_and_drop: 0 },
      ],
    });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toContain('cities.name_i18n 2/6');
    expect(r.errors[0]).not.toContain('events.title_i18n');
  });

  it('passes a clean window, and warns rather than passes when it measured nothing', () => {
    expect(
      i18nWriteProblems({ probe_ok: true, writes: 50, add_and_drop: 0, by_column: [] }),
    ).toEqual({
      errors: [],
      warnings: [],
    });
    const empty = i18nWriteProblems({ probe_ok: true, writes: 0, add_and_drop: 0 });
    expect(empty.errors).toEqual([]);
    expect(empty.warnings[0]).toContain('measured nothing');
  });

  it('treats a broken probe as an error, not a pass', () => {
    expect(i18nWriteProblems(null).errors).toHaveLength(1);
    expect(i18nWriteProblems({ writes: 0 }).errors).toHaveLength(1);
  });

  it('is wired into check-pipeline-health before the terminal exit', () => {
    const health = readFileSync(join(process.cwd(), 'scripts/check-pipeline-health.mjs'), 'utf8');
    const call = health.indexOf('/rest/v1/rpc/i18n_write_signals');
    expect(call).toBeGreaterThan(-1);
    expect(call).toBeLessThan(health.lastIndexOf('process.exit(1)'));
    const section = health.slice(call, health.lastIndexOf('process.exit(1)'));
    expect(section).toContain('if (errors.length) FAILED = true');
  });
});
