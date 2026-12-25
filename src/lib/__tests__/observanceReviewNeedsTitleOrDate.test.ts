import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 99991798198983: neither observance linker creates a review row for a match
 * with no title term and no date signal, and the existing ones are closed as
 * 'rejected' tombstones. Comment lines are stripped so the header cannot satisfy
 * an assertion.
 */
const sql = readFileSync(
  join(
    __dirname,
    '../../..',
    'supabase/migrations/99991798198983_observance_review_needs_title_or_date.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('$patch$;'));
const closes = sql.slice(sql.indexOf('$patch$;'), sql.indexOf('do $verify$'));
const verify = sql.slice(sql.indexOf('do $verify$'));
const FILTER = "\\n  where s.title_term is not null or coalesce(s.date_sig, false)\\n  on conflict";

describe('observance review needs a title term or a date signal', () => {
  it('patches both linkers in place, each anchor exactly once', () => {
    expect(sql).not.toMatch(/create or replace function/i);
    expect(patch).toContain(`_obs_s s${FILTER} (event_id, observance_id)`);
    expect(patch).toContain(`_obs_n s${FILTER} (article_id, observance_id)`);
    expect(patch.match(/<> 1 then\s+raise exception/g)).toHaveLength(2);
    expect(patch.match(/execute replace\(v_def, v_from, v_to\)/g)).toHaveLength(2);
  });

  it('closes undated description-only review rows as rejected on both tables', () => {
    for (const table of ['event_observances', 'news_observances']) {
      const stmt = closes.slice(closes.indexOf(`update public.${table}`));
      const one = stmt.slice(0, stmt.indexOf(';'));
      expect(one).toContain("set status = 'rejected'");
      expect(one).toContain("where status = 'review' and method = 'auto'");
      expect(one).toContain("evidence->>'title_term' is null");
      expect(one).toContain("not coalesce((evidence->>'date_signal')::boolean, false)");
    }
  });

  it('verifies both functions and the end state, and raises on failure', () => {
    expect(verify.match(/run_observance(_news)?_link\(text,timestamptz\)/g)).toHaveLength(2);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception/);
    expect(verify).not.toMatch(/where false|if \(?false/);
  });
});
