import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guards 99991797109310_admin_review_top_time_budget: the hourly review-queue
// refresh stopped rebuilding every source each tick and stopped running into
// the 120 s pg_cron timeout. Comment lines are stripped first, because the
// header quotes the conditions being asserted.
const DIR = join(__dirname, '../../../supabase/migrations');
const file = readdirSync(DIR).find((f) => f.endsWith('_admin_review_top_time_budget.sql'));
const sql = file
  ? readFileSync(join(DIR, file), 'utf8')
      .split('\n')
      .filter((l) => !l.trimStart().startsWith('--'))
      .join('\n')
  : '';
const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('$patch$;'));
const verify = sql.slice(sql.indexOf('do $verify$'), sql.indexOf('$verify$;'));

describe('admin_review_top_time_budget', () => {
  it('exists', () => {
    expect(file).toBeDefined();
    expect(patch.length).toBeGreaterThan(0);
    expect(verify.length).toBeGreaterThan(0);
  });

  it('raises the clean-source age cap from 60 minutes to 3 hours', () => {
    expect(patch).toContain("'      and v_state.refreshed_at + interval ''60 minutes'' > v_as_of");
    expect(patch).toContain("'      and v_state.refreshed_at + interval ''3 hours'' > v_as_of");
  });

  it('stops starting rebuilds after 60 s, but never for a never-built source or after a full refresh', () => {
    expect(patch).toMatch(
      /if v_state\.source_key is not null and not v_full_after_cache\s+and clock_timestamp\(\) - v_started > interval ''60 seconds'' then\s+v_over_budget := v_over_budget \|\| v_source\.queue_key;\s+continue;\s+end if;/,
    );
  });

  it('visits the oldest rebuild first and dirty-marks deferred sources', () => {
    expect(patch).toContain('order by st.refreshed_at asc nulls first, r.queue_key');
    expect(patch).toContain('unnest(v_deferred || v_over_budget) k');
    expect(patch).toContain("''sources_over_budget'', cardinality(v_over_budget)");
  });

  it('aborts on a missing anchor and skips a re-run', () => {
    expect(patch).toMatch(/if v_count <> 1 then\s+raise exception/);
    // The re-run check reads a comment-stripped copy, so a comment that
    // mentions v_over_budget cannot make an unpatched body look patched.
    expect(patch).toContain('v_code := regexp_replace(pg_get_functiondef(');
    expect(patch).toMatch(/strpos\(v_code, 'v_over_budget'\) > 0 then\s+raise notice/);
  });

  it('verifies the live definition, including the earlier patch', () => {
    expect(verify).toContain("strpos(v_code, 'interval ''60 minutes''') > 0");
    expect(verify).toContain(
      "strpos(v_code, 'v_state.source_key is not null and not v_full_after_cache') = 0",
    );
    expect(verify).toContain("strpos(v_code, 'interval ''19 minutes''') = 0");
    expect(verify).toMatch(
      /then\s+raise exception 'admin_review_top_time_budget: patch not present/,
    );
  });
});
