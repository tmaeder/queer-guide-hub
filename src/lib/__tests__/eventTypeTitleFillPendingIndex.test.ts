import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guards 99991797151277: the partial index only helps while its predicate
// matches the selection in api_private.run_event_type_title_fill. If the
// function's WHERE changes, the planner silently falls back to a full seq scan
// of events every hour, which is what stalled every job starting in its minute.

const DIR = join(__dirname, '../../../supabase/migrations');
const MIGRATION = '99991797151277_event_type_title_fill_pending_index.sql';

const stripComments = (sql: string) =>
  sql
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');

const norm = (s: string) =>
  s
    .replace(/\be\./g, '')
    .replace(/::jsonb/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const sql = stripComments(readFileSync(join(DIR, MIGRATION), 'utf8'));

function latestFunctionSource(): string {
  const files = readdirSync(DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  let latest = '';
  for (const f of files) {
    const body = readFileSync(join(DIR, f), 'utf8');
    if (/create or replace function api_private\.run_event_type_title_fill/i.test(body)) {
      latest = body;
    }
  }
  return latest;
}

describe('event_type_title_fill pending index', () => {
  const create = sql.slice(
    sql.indexOf('create index events_event_type_title_fill_pending_idx'),
    sql.indexOf(';', sql.indexOf('create index events_event_type_title_fill_pending_idx')),
  );

  it('creates a partial index on events ordered like the selection', () => {
    expect(create).toContain('on public.events (start_date desc nulls last)');
    expect(create).toMatch(/\bwhere\b/);
    expect(sql).not.toMatch(/concurrently/i);
  });

  it('uses the same predicate as the latest run_event_type_title_fill', () => {
    const fn = latestFunctionSource();
    expect(fn).not.toBe('');
    const m = fn.match(/from public\.events e\s+where ([\s\S]*?)\s+and not exists/);
    expect(m).not.toBeNull();
    const fnWhere = norm(m![1]);
    const idxWhere = norm(create.slice(create.search(/\bwhere\b/) + 'where'.length));
    expect(idxWhere).toBe(fnWhere);
    expect(fn).toContain('order by e.start_date desc nulls last');
  });

  it('acquires the lock with retries instead of queueing behind writers', () => {
    expect(sql).toContain("set local lock_timeout = '2s'");
    expect(sql).toMatch(/exception when lock_not_available then/);
    expect(sql).toMatch(/if v_try >= 120 then\s+raise exception/);
    expect(sql).toMatch(/perform pg_sleep\(2\)/);
  });

  it('retries for longer than the longest regular writer on events, inside the statement timeout', () => {
    // event_quality_cluster_refresh held events for 6m00s on 2026-12-13; a
    // shorter budget let the 09:36Z deploy fail behind a 3-minute writer.
    const attempts = Number(sql.match(/if v_try >= (\d+) then/)![1]);
    const lockWait = Number(sql.match(/set local lock_timeout = '(\d+)s'/)![1]);
    const pause = Number(sql.match(/perform pg_sleep\((\d+)\)/)![1]);
    const statementTimeout = Number(sql.match(/set local statement_timeout = '(\d+)s'/)![1]);
    const budget = attempts * (lockWait + pause);
    expect(budget).toBeGreaterThanOrEqual(6 * 60);
    expect(statementTimeout).toBeGreaterThan(budget);
    // the deploy job is limited to 20 minutes
    expect(statementTimeout).toBeLessThan(20 * 60);
  });

  it('verifies the index exists, is valid and carries the predicate', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    expect(verify).toContain('i.indisvalid');
    expect(verify).toContain('i.indpred is not null');
    expect(verify).toContain("not like '%event_type_title_fill%'");
    expect(verify.match(/if v_bad <> 0 then\s+raise exception 'P[12] failed/g)).toHaveLength(2);
    expect(verify).not.toMatch(/where false|or true|v_bad\s+int\s*:=/);
  });
});
