import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// One cron job runs the five email dispatchers. The behaviour (isolation,
// per-dispatcher disable, run rows) was proven on prod in a rolled-back
// transaction; this guards the source shape a later rewrite could lose.
const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/99991796671109_email_dispatch_tick.sql'),
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

const fnBody = sql.slice(sql.indexOf('as $fn$'), sql.indexOf('$fn$;'));

describe('email_dispatch_tick', () => {
  it('runs each dispatcher in its own exception block inside the loop', () => {
    const loop = fnBody.slice(fnBody.indexOf('loop'), fnBody.lastIndexOf('end loop'));
    expect(loop).toMatch(
      /begin\s+execute format\('select public\.%I\(\)', r\.fn\);\s+exception when others then/,
    );
    expect(loop).toMatch(/exception when others then[\s\S]*?'error'[\s\S]*?continue;/);
  });

  it('skips a disabled dispatcher instead of calling it', () => {
    expect(fnBody).toMatch(
      /if not r\.enabled then\s+v_skipped := v_skipped \|\| r\.slug;\s+continue;/,
    );
  });

  it('schedules only the tick and unschedules the five direct jobs', () => {
    expect(sql.match(/cron\.schedule\(/g)).toHaveLength(1);
    expect(sql).toContain(
      "perform cron.schedule('email_dispatch_tick', '* * * * *', 'select public.run_email_dispatch_tick()')",
    );
    for (const slug of [
      'email_trip_invitations',
      'email_journey_dispatch',
      'email_outbox_dispatch',
      'email_group_mentions',
      'email_operations',
    ]) {
      expect(sql.slice(sql.indexOf('do $cron$'))).toContain(`'${slug}'`);
    }
  });

  it('gives the registry row the same command as the cron job, so the reconciler can recreate it', () => {
    expect(sql).toContain("'command', 'select public.run_email_dispatch_tick()'");
  });
});
