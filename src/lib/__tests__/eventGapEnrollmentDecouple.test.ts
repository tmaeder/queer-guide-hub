/**
 * Guard for 99991797975212: claim_event_gaps() no longer enrolls on a normal
 * claim; a scheduled run_event_gap_enrollment(lane) does, under its own 170 s
 * timeout. Measured on prod: image-lane enrollment 52.8 s against the claim's
 * 45 s limit, which rolled back the throttle stamp and failed every claim.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  resolve(
    __dirname,
    '../../../supabase/migrations/99991797975212_event_gap_enrollment_decouple.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('$patch$;'));
const fn = sql.slice(
  sql.indexOf('create or replace function public.run_event_gap_enrollment'),
  sql.indexOf('revoke all on function'),
);

describe('event gap enrollment decoupled from claims', () => {
  it('patches the live claim body once, gating enrollment on the GUC', () => {
    expect(patch).toContain(
      "pg_get_functiondef('public.claim_event_gaps(text,uuid,integer,uuid[],boolean)'::regprocedure)",
    );
    expect(patch).toContain("v_from text := 'if not p_dry_run and not v_enroll then';");
    expect(patch).toContain("current_setting(''app.event_gap_enroll'', true)");
    expect(patch).toMatch(/<> 1 then\s*raise exception/);
    expect(patch).toContain('execute replace(v_def, v_from, v_to)');
    expect(patch).not.toMatch(/create or replace function/i);
  });

  it('enrolls with the GUC on and claims nothing', () => {
    expect(fn).toContain("set_config('app.event_gap_enroll', 'on', true)");
    expect(fn).toMatch(/claim_event_gaps\(p_lane, gen_random_uuid\(\), 0, null, false\)/);
  });

  it('runs both lanes from crons with their own timeout, service_role only', () => {
    for (const lane of ['image', 'content']) {
      expect(sql).toContain(`'event_gap_enrollment_${lane}'`);
      expect(sql).toContain(
        `SET statement_timeout=''170s''; select public.run_event_gap_enrollment(''${lane}'')`,
      );
    }
    expect(sql).toContain(
      'revoke all on function public.run_event_gap_enrollment(text) from public, anon, authenticated',
    );
    expect(sql).toMatch(
      /if \(select count\(\*\) from cron\.job where jobname in \('event_gap_enrollment_image', 'event_gap_enrollment_content'\) and active\) <> 2 then\s*raise exception/,
    );
  });
});
