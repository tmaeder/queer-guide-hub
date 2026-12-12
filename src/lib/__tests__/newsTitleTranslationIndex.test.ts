import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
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
});
