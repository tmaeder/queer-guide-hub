import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { TRANSLATION_LOCALES } from '../../../supabase/functions/_shared/locales';

// The news title batch query timed out on a full-table scan (43s against the
// 8s limit). 99991797085497 adds an updated_at index plus one expression
// statistic per translation locale, so the planner knows how many titles lack
// each locale. A locale added later without a statistic falls back to the
// planner's 0.5% guess, which is what kept the sequential scan.
const MIGRATION = '99991797085497_news_articles_updated_at_index.sql';
const sql = readFileSync(resolve(__dirname, '../../../supabase/migrations', MIGRATION), 'utf8')
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

describe('news title translation index', () => {
  it('indexes news_articles.updated_at', () => {
    expect(sql).toMatch(
      /create index if not exists news_articles_updated_at_idx\s+on public\.news_articles \(updated_at\);/,
    );
  });

  it('adds an expression statistic for every translation locale', () => {
    const m = sql.match(/foreach v_locale in array array\[([^\]]*)\]/);
    expect(m).not.toBeNull();
    const locales = [...m![1].matchAll(/'([a-z]{2})'/g)].map((x) => x[1]).sort();
    expect(locales).toEqual([...TRANSLATION_LOCALES].sort());
    expect(sql).toContain('on ((title_i18n ->> %L)) from public.news_articles');
  });

  it('asserts the index and all ten statistics after creating them', () => {
    expect(sql).toMatch(
      /if to_regclass\('public\.news_articles_updated_at_idx'\) is null then\s+raise exception/,
    );
    expect(sql).toMatch(/if v_stx <> 10 then\s+raise exception/);
  });

  it('uses session SETs at top level, because db push runs outside a transaction block', () => {
    // A top-level SET LOCAL is a no-op under `supabase db push` (25P01), which
    // let the ANALYZE run at the full statistics target and hit the 2-minute
    // statement_timeout on prod. SET LOCAL inside a DO block is fine.
    expect(sql).not.toMatch(/^set local /m);
    const analyze = sql.indexOf('analyze public.news_articles');
    expect(sql.lastIndexOf('set statement_timeout', analyze)).toBeGreaterThan(-1);
    expect(sql.lastIndexOf('set default_statistics_target = 25;', analyze)).toBeGreaterThan(-1);
    const after = sql.slice(analyze);
    for (const guc of ['default_statistics_target', 'statement_timeout', 'lock_timeout']) {
      expect(after).toContain(`reset ${guc};`);
    }
  });

  it('collects every locale statistic without analyzing unrelated content', async () => {
    const db = new PGlite();
    try {
      const originalTarget = await db.query('show default_statistics_target');
      await db.exec(`create table public.news_articles (
        id integer, title text, title_i18n jsonb, updated_at timestamptz, unrelated_content text
      );
      insert into public.news_articles
        select n, 'Title ' || n, jsonb_build_object('fr', 'Titre ' || n),
          now() - n * interval '1 minute', repeat('unrelated content ', 1000)
        from generate_series(1, 1000) n;`);
      await db.exec(`begin; ${sql} commit;`);
      const expressions = await db.query<{ count: number }>(
        'select count(*)::integer as count from pg_statistic_ext_data where stxdexpr is not null',
      );
      expect(expressions.rows[0].count).toBe(TRANSLATION_LOCALES.length);
      const columns = await db.query<{ attname: string }>(
        "select attname from pg_stats where schemaname='public' and tablename='news_articles' order by attname",
      );
      expect(columns.rows.map((row) => row.attname)).toEqual(['title', 'title_i18n', 'updated_at']);
      expect((await db.query('show default_statistics_target')).rows).toEqual(originalTarget.rows);
    } finally {
      await db.close();
    }
  }, 30000);
});
