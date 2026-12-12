/**
 * Guard for 99991797076852: claim_event_gaps() gets a 45 s statement timeout
 * (its measured real-path cost is 13-20 s, against the old 20 s limit), and
 * event_image_backfill is re-enabled with its cron recreated. Comment lines
 * are stripped so the header cannot satisfy the assertions.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  resolve(
    __dirname,
    '../../../supabase/migrations/99991797076852_event_image_backfill_reenable.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

const change = sql.slice(0, sql.indexOf('do $verify$'));
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('event_image_backfill re-enable migration', () => {
  it('raises the claim timeout on the exact function signature', () => {
    expect(change).toMatch(
      /alter function public\.claim_event_gaps\(text, uuid, integer, uuid\[\], boolean\)\s+set statement_timeout = '45s';/,
    );
    expect(change).not.toMatch(/create or replace function/i);
  });

  it('re-enables, resets the counters and schedules the tracked command', () => {
    expect(change).toContain(
      'set enabled = true, consecutive_failures = 0, consecutive_partials = 0',
    );
    expect(change).toContain('public.admin_automation_effective_command(r.slug, r.command)');
    expect(change).toContain('perform cron.schedule(r.jobname, r.schedule, v_cmd)');
    expect(change).not.toMatch(/sync_automations_to_cron\s*\(/);
  });

  it('fails if the timeout or the plan setting is lost, or the job is not live', () => {
    expect(verify).toMatch(
      /'statement_timeout=45s' = any\(p\.proconfig\)\s*and 'plan_cache_mode=force_custom_plan' = any\(p\.proconfig\)\s*\) then\s*raise exception/,
    );
    expect(verify).toMatch(
      /a\.enabled and a\.lifecycle_state = 'active' and j\.active\s*and j\.command like 'SELECT public\.admin_automation_run_begin\(%'\s*\) then\s*raise exception 'event_image_backfill is not re-enabled and scheduled'/,
    );
  });
});
