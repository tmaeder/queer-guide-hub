import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Guards 99991798227541: northalsted.com news as an RSS news source. */

const MIGRATION = '99991798227541_northalsted_news_source';
const sql = readFileSync(join(process.cwd(), 'supabase', 'migrations', `${MIGRATION}.sql`), 'utf8')
  .split('\n')
  .map((l) => l.replace(/\s--.*$/, '').replace(/^--.*$/, ''))
  .join('\n');

describe(MIGRATION, () => {
  it('gives the publisher org the publisher role before linking it', () => {
    expect(sql.indexOf("array_append(coalesce(roles, '{}'), 'publisher')")).toBeGreaterThan(-1);
    expect(sql.indexOf("array_append(coalesce(roles, '{}'), 'publisher')")).toBeLessThan(sql.indexOf('insert into public.news_sources'));
  });

  it('registers the news feed once, daily, not auto-published', () => {
    expect(sql).toContain("'https://northalsted.com/news/feed/'");
    expect(sql).toMatch(/'rss', 'news', 'community', 1440, true, false, false/);
    expect(sql).toMatch(/where not exists \(select 1 from public\.news_sources/);
  });

  it('postcondition raises', () => {
    expect(sql).toMatch(/raise exception 'northalsted news source missing'/);
  });
});
