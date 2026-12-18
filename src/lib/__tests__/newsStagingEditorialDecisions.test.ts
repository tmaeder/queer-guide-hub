import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261218184511: the owner's decision on 11 stuck news rows (reject 7
 * promos and episode notes, publish 4 stories). Comment lines are stripped so
 * the header, which lists every row, cannot satisfy an assertion.
 */
const sql = readFileSync(
  join(
    __dirname,
    '../../..',
    'supabase/migrations/20261218184511_news_staging_editorial_decisions.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const values = sql.slice(sql.indexOf('join (values'), sql.indexOf('d(prefix, decision)'));
const publish = sql.slice(sql.indexOf('do $publish$'), sql.indexOf('end $publish$'));
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('news editorial decisions', () => {
  it('decides exactly the 11 named rows: 7 rejects, 4 publishes', () => {
    expect(values.match(/'reject'/g)).toHaveLength(7);
    expect(values.match(/'publish'/g)).toHaveLength(4);
    for (const id of ['48df4772', 'b6439a1d', '8d7052e6', '4788bdee']) {
      expect(values).toContain(`('${id}','publish')`);
    }
  });

  it('only acts on rows still pending, approved and unlinked', () => {
    expect(sql).toContain(
      "s.disposition = 'pending' and s.target_record_id is null\n   and s.review_status in ('auto','approved') and s.ai_validation_status = 'approved'",
    );
  });

  it('publishes through the single-row human commit and records what it cleared', () => {
    expect(publish).toContain(
      "public.commit_news_staging_item(r.sid, 'review:owner-decision-2026-12-18')",
    );
    expect(publish).toContain(
      "'cleared_blocked_reasons', to_jsonb(a.auto_publish_blocked_reasons)",
    );
    expect(publish).toContain(
      "quality_status = 'passed', auto_publish_blocked_reasons = '{}'::text[], seo_indexable = true",
    );
    expect(publish).toMatch(/where a\.id = v_article;/);
  });

  it('removes only the exact newsletter phrase, only on published rows', () => {
    const edits = sql.match(
      /replace\(s\.normalized_data->>'\w+', 'Subscribe to our Newsletter today', ''\)/g,
    );
    expect(edits).toHaveLength(3);
    expect(sql).toMatch(
      /where s\.id = d\.sid and d\.decision = 'publish'\s+and \(s\.normalized_data->>'content' like/,
    );
  });

  it('never writes to news_articles outside the publish loop', () => {
    const outside = sql.replace(publish, '');
    expect(outside).not.toMatch(/(update|insert into|delete from)\s+public\.news_articles/i);
  });

  it('verifies every decision landed', () => {
    expect(verify).toContain("a.quality_status = 'passed' and a.seo_indexable");
    expect(verify).toMatch(/then\s+raise exception 'editorial decisions not applied/);
  });
});
