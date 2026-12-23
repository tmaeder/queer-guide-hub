/**
 * 999917980035333: the news dedup sweep reads only (source, day) groups that
 * received an article recently, through a covering index, and compares bodies
 * only for title-key pairs. Asserted on comment-stripped SQL: the header quotes
 * the old query.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const raw = readFileSync(
  resolve(__dirname, '../../../supabase/migrations/999917980035333_dedup_truth_news_timeout.sql'),
  'utf8',
);
const sql = raw
  .split('\n')
  .map((l) => l.replace(/^\s*--.*$/, ''))
  .join('\n');
const newBlock = sql.slice(sql.indexOf('$new$'), sql.lastIndexOf('$new$'));

describe('dedup_truth_news timeout fix', () => {
  it('keys only groups that got an article recently', () => {
    expect(newBlock).toMatch(/created_at > now\(\) - interval '14 days'/);
    expect(newBlock).toMatch(/from recent r\s+join public\.news_articles n/);
  });

  it('keeps the match predicates of the old query', () => {
    for (const p of [
      'a.source_id = b.source_id and a.pday = b.pday and a.id < b.id and a.dsp = b.dsp',
      'length(a.dsp) >= 6',
      'a.content is not null and length(a.content) >= 32 and a.content = b.content',
      "a.canonical_url is not null and a.canonical_url <> '' and a.canonical_url = b.canonical_url",
      'limit 800',
    ])
      expect(newBlock).toContain(p);
  });

  it('never carries article bodies through the key join', () => {
    const keys = newBlock.slice(newBlock.indexOf('keys as'), newBlock.indexOf('pairs as'));
    expect(keys).not.toMatch(/content/);
  });

  it('creates the covering index the key lookup reads', () => {
    expect(sql).toMatch(
      /create index if not exists news_articles_source_published_live_idx\s+on public\.news_articles \(source_id, published_at\) include \(title\)\s+where duplicate_of_id is null/,
    );
  });
});
