import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards 99991797060610_cron_minute_20_startup_timeouts.sql.
 *
 * Nine hourly jobs started at :19/:20, where pg_cron hit `job startup
 * timeout` about 15 times an hour (358 of 398 startup timeouts in 24h). Four
 * of them ran in at most 5 of 24 hours. A startup timeout is recorded as a
 * `partial` run, so nothing went red. The migration gives each its own sparse
 * minute; this test keeps them off :19/:20 and apart.
 */

const VERSION = '99991797060610';
const MIGRATIONS = join(__dirname, '../../../supabase/migrations');
const files = readdirSync(MIGRATIONS)
  .filter((n) => n.endsWith('.sql'))
  .sort();
const file = files.find((n) => n.startsWith(VERSION));
if (!file) throw new Error('migration missing');
const stripComments = (s: string) =>
  s
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('--'))
    .join('\n');
const sql = stripComments(readFileSync(join(MIGRATIONS, file), 'utf8'));
const statements = sql.slice(0, sql.indexOf('do $verify$'));
const verify = sql.slice(sql.indexOf('do $verify$'));

const JOBS: Record<string, string> = {
  review_worklist_refresh: '12 * * * *',
  visibility_score_batch: '53 * * * *',
  venue_centroid_repair: '59 * * * *',
  cron_failure_sweep: '29 * * * *',
  wf_marketplace_sync_merchants: '3 * * * *',
  guide_editorial_review_due: '21 * * * *',
  staging_review_sweep: '9 * * * *',
  content_revision_prune: '39 * * * *',
  event_type_title_fill: '57 * * * *',
};

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('hourly jobs moved off minute :20', () => {
  it('sets each job to its target schedule', () => {
    for (const [slug, schedule] of Object.entries(JOBS)) {
      expect(statements).toMatch(new RegExp(`\\('${slug}',\\s+'${escapeRegExp(schedule)}'\\)`));
    }
    expect(statements.match(/\('[a-z_]+',\s+'[0-9]{1,2} \* \* \* \*'\)/g)?.length).toBe(
      Object.keys(JOBS).length,
    );
  });

  it('keeps them hourly, off :19/:20, on distinct minutes', () => {
    const minutes = Object.values(JOBS).map((s) => {
      expect(s).toMatch(/^[0-9]{1,2} \* \* \* \*$/);
      return Number(s.split(' ')[0]);
    });
    expect(minutes).not.toContain(19);
    expect(minutes).not.toContain(20);
    expect(new Set(minutes).size).toBe(minutes.length);
    // The four admin refreshes stay on distinct minutes (:07, :33, :47 + this one).
    expect([7, 33, 47]).not.toContain(Number(JOBS.review_worklist_refresh.split(' ')[0]));
  });

  it('writes the registry (canonical) and the live cron, softly', () => {
    expect(statements).toMatch(
      /update public\.admin_automations set schedule = r\.schedule where slug = r\.slug/,
    );
    expect(statements).toMatch(/perform cron\.alter_job\(v_job, schedule => r\.schedule\)/);
    expect(statements).toMatch(/if v_job is null then\s+raise notice '[^']*'/);
    expect(statements).not.toMatch(/raise exception/);
    expect(statements).not.toMatch(/sync_automations_to_cron/);
  });

  it('verifies every job in registry and cron, and raises', () => {
    for (const slug of Object.keys(JOBS)) {
      expect(verify.match(new RegExp(`'${slug}'`, 'g'))?.length).toBe(2);
    }
    expect(verify).toContain("split_part(a.schedule, ' ', 1) in ('19', '20')");
    expect(verify).toMatch(/j\.schedule is distinct from a\.schedule/);
    expect(verify).toMatch(/count\(distinct split_part\(a\.schedule, ' ', 1\)\)/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P1 failed/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P2 failed/);
    expect(verify.match(/if v_bad <> 0 then/g)?.length).toBe(2);
    expect(verify).not.toMatch(/where false|or true|if false|v_bad\s+int\s*:=/i);
  });

  it('no later migration moves one of them back to :19/:20', () => {
    const later = files.filter((n) => n > file);
    for (const name of later) {
      const body = stripComments(readFileSync(join(MIGRATIONS, name), 'utf8'));
      for (const slug of Object.keys(JOBS)) {
        expect(body).not.toMatch(new RegExp(`'${slug}',\\s*'(19|20) \\* \\* \\* \\*'`));
      }
    }
  });
});
