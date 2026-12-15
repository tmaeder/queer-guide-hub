import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards 99991797367726_cron_move_nightly_stall_jobs.sql.
 *
 * pg_cron stopped starting jobs at 04:21-04:25 and 04:40-04:43 every night,
 * and each stall ended when city_quality_issue_sync or dedup_truth_marketplace
 * was cancelled by its statement timeout. Both move to the sparse :44 minute of
 * hours 00 and 01. This test keeps them there and out of 03:xx/04:xx.
 */

const VERSION = '99991797367726';
const MIGRATIONS = join(__dirname, '../../../supabase/migrations');
const file = readdirSync(MIGRATIONS).find((n) => n.startsWith(VERSION) && n.endsWith('.sql'));
if (!file) throw new Error('migration missing');
const sql = readFileSync(join(MIGRATIONS, file), 'utf8')
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');
const statements = sql.slice(0, sql.indexOf('do $verify$'));
const verify = sql.slice(sql.indexOf('do $verify$'));

const JOBS: Record<string, string> = {
  city_quality_issue_sync: '44 1 * * *',
  dedup_truth_marketplace: '44 0 * * *',
};

const pairs = (s: string) =>
  [...s.matchAll(/\('([a-z_]+)',\s+'([^']+)'\)/g)].map((m) => [m[1], m[2]]);

describe('nightly stall jobs moved out of 04:xx', () => {
  it('sets each job to its target schedule, in both the schedule and verify blocks', () => {
    expect(Object.fromEntries(pairs(statements))).toEqual(JOBS);
    expect(Object.fromEntries(pairs(verify))).toEqual(JOBS);
  });

  it('keeps them daily, out of 03:xx/04:xx, off :00/:x5, in different hours', () => {
    const hours = Object.values(JOBS).map((s) => {
      expect(s).toMatch(/^[0-9]{1,2} [0-9]{1,2} \* \* \*$/);
      const [m, h] = s.split(' ').map(Number);
      expect(m % 5).not.toBe(0);
      expect([3, 4]).not.toContain(h);
      return h;
    });
    expect(new Set(hours).size).toBe(hours.length);
  });

  it('updates the registry before the cron job and checks both', () => {
    expect(statements.indexOf('update public.admin_automations')).toBeLessThan(
      statements.indexOf('cron.alter_job'),
    );
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P1 failed/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P2 failed/);
    expect(verify).not.toMatch(/where false|if \(?false\)?/i);
  });
});
