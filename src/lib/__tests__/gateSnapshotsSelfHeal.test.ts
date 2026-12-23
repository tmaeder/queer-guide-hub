import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards 99991798017264: gate_snapshots_refresh runs every 15 min and skips any
 * RPC whose snapshot is fresh, so one missed hourly run no longer pushes the
 * PR gates onto the live call (which cannot fit the 8s ceiling on this box).
 */
const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/99991798017264_gate_snapshots_self_heal.sql'),
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

describe('gate snapshots self-heal', () => {
  it('patches refresh_gate_snapshots instead of restating it', () => {
    expect(sql).toMatch(/pg_get_functiondef\('public\.refresh_gate_snapshots\(\)'::regprocedure\)/);
    expect(sql).toMatch(/execute replace\(v_def, v_anchor, v_new\)/);
    expect(sql).not.toMatch(/create\s+or\s+replace\s+function\s+public\.refresh_gate_snapshots/i);
  });

  it('skips only fresh, error-free snapshots, and the window is under an hour', () => {
    const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('$patch$;'));
    expect(patch).toMatch(/g\.last_error is null/);
    expect(patch).toMatch(/g\.computed_at > now\(\) - interval ''50 minutes''/);
    expect(patch).toMatch(/continue;/);
  });

  it('sets the 15-minute schedule in the registry and the live cron', () => {
    const n = sql.match(/'3,18,33,48 \* \* \* \*'/g)?.length ?? 0;
    expect(n).toBeGreaterThanOrEqual(3);
    expect(sql).toMatch(/update public\.admin_automations\s+set schedule = '3,18,33,48/);
    expect(sql).toMatch(/cron\.alter_job\(v_job, schedule => '3,18,33,48/);
  });

  it('verify block raises on each postcondition', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    expect(verify.match(/raise exception 'P[1-3] failed/g)?.length).toBe(3);
  });
});
