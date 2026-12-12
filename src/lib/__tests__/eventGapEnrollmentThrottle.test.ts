/**
 * Guard for 99991797068558: claim_event_gaps() runs its enrollment scan at
 * most every 30 minutes per lane (always for explicit p_event_ids), and then
 * enrolls up to 200. Measured on prod: a throttled claim 3.9 s against
 * 13-23 s with the scan. Comment lines are stripped from the migration so its
 * header cannot satisfy the assertions.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  resolve(
    __dirname,
    '../../../supabase/migrations/99991797068558_event_gap_enrollment_throttle.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('$patch$;'));
const verify = sql.slice(sql.indexOf('do $verify$'), sql.indexOf('$verify$;'));

describe('event gap enrollment throttle', () => {
  it('creates a lane-keyed state table closed to clients', () => {
    expect(sql).toMatch(
      /create table if not exists public\.event_gap_enrollment_state \(\s*lane\s+text primary key/,
    );
    expect(sql).toContain(
      'alter table public.event_gap_enrollment_state enable row level security',
    );
    expect(sql).toContain(
      'revoke all on public.event_gap_enrollment_state from public, anon, authenticated',
    );
  });

  it('patches the live body with exactly-once anchors instead of restating it', () => {
    expect(patch).toContain(
      "pg_get_functiondef('public.claim_event_gaps(text,uuid,integer,uuid[],boolean)'::regprocedure)",
    );
    expect(patch).toMatch(
      /<> 1 then\s*raise exception 'claim_event_gaps: anchor % does not occur exactly once'/,
    );
    expect(patch).toContain('execute v_def');
    expect(patch).not.toMatch(/create or replace function/i);
  });

  it('always enrolls explicit ids and claims the 30-minute slot atomically otherwise', () => {
    expect(patch).toContain(String.raw`v_enroll := p_event_ids is not null;`);
    expect(patch).toContain(String.raw`if not p_dry_run and not v_enroll then`);
    expect(patch).toContain(String.raw`on conflict (lane) do update set enrolled_at=now()`);
    expect(patch).toContain(String.raw`where st.enrolled_at < now() - interval ''30 minutes''`);
    expect(patch).toContain(String.raw`returning true into v_enroll;`);
    expect(patch).toContain(
      String.raw`if not p_dry_run and v_enroll then\n   insert into public.event_gap_queue`,
    );
  });

  it('enrolls up to 200 when the scan runs, and keeps p_limit for explicit ids', () => {
    expect(patch).toContain(
      'limit case when p_event_ids is not null then greatest(0,least(coalesce(p_limit,8),40)) else 200 end',
    );
  });

  it('verifies the live function is throttled and kept force_custom_plan', () => {
    expect(verify).toMatch(
      /position\('if not p_dry_run and v_enroll then' in v_src\) = 0[\s\S]*?then\s*raise exception 'claim_event_gaps enrollment is not throttled'/,
    );
    expect(verify).toMatch(/force_custom_plan' = any\(v_cfg\)\) then\s*raise exception/);
  });
});
