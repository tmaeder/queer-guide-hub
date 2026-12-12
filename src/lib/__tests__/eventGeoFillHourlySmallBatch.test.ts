import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// event_geo_fill was disabled from 2026-10-29: at batch 500 it ran past its time
// budget and auto-paused. 99991797089747 re-enables it at batch 100, hourly.
const MIGRATION = '99991797089747_event_geo_fill_hourly_small_batch.sql';
const raw = readFileSync(join(process.cwd(), 'supabase/migrations', MIGRATION), 'utf8');
// The header quotes the old batch size and the measurements; assert on SQL only.
const sql = raw
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const reenable = sql.slice(sql.indexOf('do $reenable$'), sql.indexOf('$reenable$;'));
const verify = sql.slice(sql.indexOf('do $verify$'), sql.indexOf('$verify$;'));

describe('event_geo_fill re-enable (99991797089747)', () => {
  it('has both blocks', () => {
    expect(reenable.length).toBeGreaterThan(100);
    expect(verify.length).toBeGreaterThan(100);
  });

  it('runs the fill at batch 100, never the batch that timed out', () => {
    expect(reenable).toContain("'SELECT public.run_event_geo_fill(100)'");
    expect(sql).not.toMatch(/run_event_geo_fill\(\s*(500|[2-9]\d\d|\d{4,})\s*\)/);
  });

  it('schedules it hourly off the hour, in the registry and in pg_cron', () => {
    expect(reenable).toMatch(/schedule\s*=\s*'37 \* \* \* \*'/);
    expect(reenable).toMatch(/cron\.schedule\(r\.jobname, '37 \* \* \* \*', v_cmd\)/);
    expect(reenable).toMatch(
      /cron\.alter_job\(v_job, schedule => '37 \* \* \* \*', command => v_cmd, active => true\)/,
    );
  });

  it('enables the registry row and resets its failure counters', () => {
    expect(reenable).toMatch(/set enabled = true/);
    expect(reenable).toMatch(/consecutive_failures = 0/);
    expect(reenable).toMatch(/consecutive_partials = 0/);
  });

  it('schedules the registry-derived command, not a hand-written one', () => {
    expect(reenable).toMatch(/v_cmd := public\.admin_automation_effective_command\(r\.slug,/);
    expect(reenable).not.toMatch(/net\.http_post/);
  });

  it('verifies the end state and raises when it is not reached', () => {
    expect(verify).toMatch(/a\.enabled and a\.lifecycle_state = 'active' and j\.active/);
    expect(verify).toMatch(/j\.schedule = '37 \* \* \* \*'/);
    expect(verify).toMatch(/a\.action->>'command' = 'SELECT public\.run_event_geo_fill\(100\)'/);
    expect(verify).toMatch(
      /raise exception 'event_geo_fill is not re-enabled hourly at batch 100'/,
    );
  });
});
