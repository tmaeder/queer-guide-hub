/**
 * Guards 99991796677404_review_admin_cron_load.sql.
 *
 * Assertions run on comment-stripped SQL: the header quotes most of the
 * strings checked here, so an unstripped search would pass on prose alone.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE = join(process.cwd(), 'supabase/migrations/99991796677404_review_admin_cron_load.sql');
const sql = readFileSync(FILE, 'utf8')
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

describe('review/admin cron load migration', () => {
  it('slows review_autonomy and admin_counts_refresh in registry and cron, and verifies both', () => {
    expect(sql.match(/'review_autonomy',\s+'6-59\/10 \* \* \* \*'/g)).toHaveLength(2);
    expect(sql.match(/'admin_counts_refresh',\s+'9-59\/15 \* \* \* \*'/g)).toHaveLength(2);
    expect(sql).toMatch(/update public\.admin_automations\s+set schedule = r\.sched/);
    expect(sql).toMatch(/perform cron\.alter_job\(j\.jobid, schedule => r\.sched\)/);
  });

  it('gates exactly the four empty sweeps behind a 3-hour state row, not dry or manual runs', () => {
    for (const fn of [
      'reconcile_historical_event_brevity',
      'reconcile_historical_event_copy_absence',
      'reconcile_publisher_event_copy',
      'reconcile_dead_review_groups',
    ]) {
      expect(sql).toMatch(new RegExp(`case when v_heavy then (public|api_private)\\.${fn}\\(`));
    }
    expect(sql).toMatch(/v_heavy := p_dry_run or auth\.uid\(\) is not null or not exists\(/);
    expect(sql).toMatch(/s\.ran_at > now\(\)-interval ''3 hours''/);
    expect(sql).toMatch(
      /<> 4 then\s+raise exception 'run_review_automatic_resolution: expected 4 gated sweeps'/,
    );
  });

  it('keeps the reaper response window but makes it an indexed range', () => {
    expect(sql).toMatch(/AND resp\.created >= COALESCE\(req\.created_at,/);
    expect(sql).toMatch(
      /CASE WHEN req\.request_id IS NULL THEN ''infinity''::timestamptz ELSE ''-infinity''::timestamptz END/,
    );
    expect(sql).toMatch(
      /\+ make_interval\(secs => \(COALESCE\(req\.timeout_ms, 5000\) \/ 1000\.0\) \+ p_grace_seconds\),/,
    );
  });

  it('adds the same role prefilter to both copies of the tag editorial logic', () => {
    expect(sql).toMatch(
      /AND \(\(t\.publication_role = ''article''::text\) OR \(\(t\.publication_role = ANY/,
    );
    expect(sql).toMatch(
      /and \(t\.publication_role=''article'' or \(t\.publication_role in \(''utility'',''entity_redirect''\) and t\.seo_indexable\)\)/,
    );
  });

  it('strips comments before asserting on function definitions', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    expect(verify.match(/pg_get_functiondef/g)?.length).toBe(
      verify.match(/regexp_replace\(pg_get_functiondef/g)?.length,
    );
  });
});
