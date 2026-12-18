import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261218183321: approved news staging rows that re-fetch an article
 * which already existed are linked to it and closed as 'skipped'. The article
 * itself must never be touched, because the whole reason commit refuses these
 * rows is that re-committing would overwrite the live quality verdict.
 * Comment lines are stripped so the header cannot satisfy an assertion.
 */
const sql = readFileSync(
  join(
    __dirname,
    '../../..',
    'supabase/migrations/20261218183321_news_staging_refetch_link_existing.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const select = sql.slice(
  sql.indexOf('create temp table _news_refetch'),
  sql.indexOf('update public.ingestion_staging'),
);
const update = sql.slice(
  sql.indexOf('update public.ingestion_staging'),
  sql.indexOf('insert into public.ingestion_events'),
);
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('news re-fetch closure', () => {
  it('never writes to news_articles', () => {
    expect(sql).not.toMatch(/(update|insert into|delete from)\s+public\.news_articles/i);
  });

  it('takes only approved pending rows whose article is older', () => {
    expect(select).toContain("s.disposition = 'pending'");
    expect(select).toContain(
      "s.review_status in ('auto','approved') and s.ai_validation_status = 'approved'",
    );
    expect(select).toContain('s.target_record_id is null');
    expect(select).toContain('a.created_at < s.created_at');
  });

  it('links each row to its article and closes it as skipped', () => {
    expect(update).toContain("set disposition = 'skipped', target_record_id = r.aid");
    expect(update).toContain("s.disposition = 'pending' and s.target_record_id is null");
  });

  it('records the prior values', () => {
    expect(sql).toContain("'before', r.before");
  });

  it('verifies nothing is left and no article changed', () => {
    expect(verify).toMatch(/if v_left <> 0 then raise exception/);
    expect(verify).toMatch(
      /a\.quality_status is distinct from r\.live_qs or a\.seo_indexable is distinct from r\.live_idx;\s+if v_moved <> 0 then raise exception/,
    );
  });
});
