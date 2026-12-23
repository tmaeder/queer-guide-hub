import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { SNAPSHOT_MAX_AGE_MIN } from '../../../scripts/lib/gate-rpc.mjs';

/**
 * Guards 99991796979417_admin_refreshes_hourly.sql and the thresholds that
 * move with it. The four admin refreshes now run hourly; anything that judges
 * their output by age must tolerate an hour, or the health script and the PR
 * gates fail (or silently fall back to the expensive live call) on a correct
 * deploy.
 */

const ROOT = join(__dirname, '../../..');
const MIGRATIONS = join(ROOT, 'supabase/migrations');
const raw = (() => {
  const f = readdirSync(MIGRATIONS).find((n) => n.startsWith('99991796979417'));
  if (!f) throw new Error('migration missing');
  return readFileSync(join(MIGRATIONS, f), 'utf8');
})();
const sql = raw
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');
const statements = sql.slice(0, sql.indexOf('do $verify$'));
const verify = sql.slice(sql.indexOf('do $verify$'));
const health = readFileSync(join(ROOT, 'scripts/check-pipeline-health.mjs'), 'utf8');

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const JOBS: Record<string, string> = {
  review_worklist_refresh: '19 * * * *',
  admin_review_queue_top_refresh: '7 * * * *',
  gate_snapshots_refresh: '33 * * * *',
  admin_review_counts_refresh: '47 * * * *',
};

describe('admin refreshes run hourly', () => {
  it('moves all four jobs to an hourly schedule', () => {
    for (const [slug, schedule] of Object.entries(JOBS)) {
      expect(statements).toContain(`('${slug}',`);
      expect(statements).toMatch(new RegExp(`'${slug}',\\s+'${escapeRegExp(schedule)}'`));
    }
  });

  it('staggers them so no two start in the same minute', () => {
    const minutes = Object.values(JOBS).map((s) => s.split(' ')[0]);
    expect(new Set(minutes).size).toBe(minutes.length);
  });

  it('writes the registry (canonical) and the live cron', () => {
    expect(statements).toMatch(
      /update public\.admin_automations set schedule = r\.schedule where slug = r\.slug/,
    );
    expect(statements).toMatch(/perform cron\.alter_job\(v_job, schedule => r\.schedule\)/);
    expect(statements).not.toMatch(/sync_automations_to_cron/);
  });

  it('is soft on a missing cron job (CI snapshots)', () => {
    expect(statements).toMatch(/if v_job is null then\s+raise notice '[^']*'/);
    expect(statements).not.toMatch(/raise exception/);
  });

  it('asserts hourly in registry and cron, and raises', () => {
    expect(verify).toContain('[0-9]{1,2} \\* \\* \\* \\*$');
    expect(verify).toMatch(/j\.schedule is distinct from a\.schedule/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P1 failed/);
  });

  it('health checks tolerate one missed tick and fail on two', () => {
    // The refreshes moved to every 3 hours in 99991798035456.
    const m = health.match(/const ADMIN_REFRESH_MAX_AGE_S = ([^\n]+)/);
    expect(m).not.toBeNull();
    const seconds = Function(`return (${m![1]})`)() as number;
    expect(seconds).toBeGreaterThan(6 * 3600);
    expect(seconds).toBeLessThan(9 * 3600);
    expect(health.match(/age > ADMIN_REFRESH_MAX_AGE_S/g)?.length).toBe(2);
    expect(health).not.toMatch(/age > 3600\)/);
  });

  it('PR gates accept a snapshot from the previous hourly run', () => {
    expect(SNAPSHOT_MAX_AGE_MIN).toBeGreaterThan(60);
    expect(SNAPSHOT_MAX_AGE_MIN).toBeLessThan(120);
  });
});
