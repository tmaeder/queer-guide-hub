/**
 * Guards 99991796754201_nightly_cron_timeouts_and_paused_backstops.sql.
 * Comment-stripped: the header quotes the slugs and timeouts asserted here.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(
  join(
    process.cwd(),
    'supabase/migrations/99991796754201_nightly_cron_timeouts_and_paused_backstops.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

describe('nightly cron timeouts migration', () => {
  it('sets the timeout in the registry and the live job, and verifies both', () => {
    expect(sql).toMatch(
      /update public\.admin_automations a\s+set action = jsonb_set\(a\.action, '\{command\}'/,
    );
    expect(sql).toMatch(/perform cron\.alter_job\(j\.jobid, command =>/);
    expect(sql).toMatch(/raise exception 'nightly cron timeouts: % job\(s\) not applied'/);
    // 9 slugs in the loop + 11 in the verify list; event cluster gets 360s twice.
    expect(sql.match(/'event_quality_cluster_refresh',\s*'360s'/g)).toHaveLength(2);
    expect(sql.match(/'kink_tag_fill',\s*'300s'/g)).toHaveLength(2);
  });

  it('reschedules re-enabled http crons through the run-tracking wrapper', () => {
    expect(sql).toMatch(
      /public\.admin_automation_effective_command\(a\.slug, a\.action->>'command'\) cmd/,
    );
    expect(sql).toMatch(/perform cron\.schedule\(r\.jobname, r\.schedule, r\.cmd\)/);
    expect(sql).toMatch(/raise exception 'paused crons: % not re-enabled and scheduled'/);
    // The ingestion queue parents are rollout flags and must stay untouched.
    expect(sql).not.toMatch(/_ingestion_queue/);
  });
});
