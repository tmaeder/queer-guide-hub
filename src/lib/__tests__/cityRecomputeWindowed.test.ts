/**
 * Guard for 99991797065203: the city completeness and trust recomputes run over
 * a moving window of cities instead of their whole scope.
 *
 * Both jobs failed every night from 2026-12-05 on statement timeouts once the
 * scope reached 16k cities, and each failure rolled back, so the scope never
 * shrank. These assertions read the migration with comment lines removed, so
 * the header's description of the fix cannot satisfy them.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION = '99991797065203_city_recompute_windowed.sql';

const sql = readFileSync(resolve(__dirname, '../../../supabase/migrations', MIGRATION), 'utf8')
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('$patch$;'));
const schedule = sql.slice(sql.indexOf('do $schedule$'), sql.indexOf('$schedule$;'));
const verify = sql.slice(sql.indexOf('do $verify$'), sql.indexOf('$verify$;'));

describe('city recompute window migration', () => {
  it('patches both recomputes with their window sizes', () => {
    expect(patch).toMatch(/\('run_city_completeness_recompute',\s*1000\)/);
    expect(patch).toMatch(/\('run_city_trust_recompute',\s*500\)/);
  });

  it('patches from pg_get_functiondef and refuses an anchor that is not unique', () => {
    expect(patch).toContain('pg_get_functiondef(p.oid)');
    expect(patch).toMatch(/<> 1 then\s*raise exception '%: anchor % does not occur exactly once'/);
    expect(patch).toContain('execute v_def');
    expect(patch).not.toMatch(/create or replace function/i);
  });

  it('restricts the scope to the window without dropping its own predicate', () => {
    expect(patch).toContain(
      String.raw`E'    FROM public.cities c\n    WHERE c.duplicate_of_id IS NULL\n'` +
        '\n' +
        String.raw`        || E'      AND (v_lo IS NULL OR c.id > v_lo) AND c.id <= v_hi\n'`,
    );
  });

  it('resumes after the last successful window and wraps at the end', () => {
    expect(patch).toContain(String.raw`r.status = ''success''`);
    expect(patch).toContain(String.raw`r.summary ? ''window_hi''`);
    expect(patch).toContain('ORDER BY r.started_at DESC LIMIT 1');
    expect(patch).toMatch(/IF v_hi IS NULL THEN\\n'\s*\|\| E' {4}v_lo := NULL;/);
    expect(patch).not.toMatch(/max\(w\.id\)/);
  });

  it('records the window in the run summary', () => {
    expect(patch).toContain(`'window',v_window,'window_lo',v_lo,'window_hi',v_hi`);
  });

  it('moves both jobs out of the 03:20-03:45 burst and re-enables the trust job', () => {
    expect(schedule).toContain(`set schedule = '14 */2 * * *'`);
    expect(schedule).toMatch(
      /set schedule = '44 \*\/2 \* \* \*', enabled = true, consecutive_failures = 0/,
    );
    expect(schedule).toContain(
      `SET statement_timeout='300s'; SELECT public.run_city_trust_recompute();`,
    );
    expect(schedule).toContain(`cron.schedule('city_trust_recompute'`);
  });

  it('verifies the end state and raises when it is not reached', () => {
    expect(verify).toMatch(
      /c\.id <= v_hi[\s\S]*raise exception 'a city recompute is not windowed'/,
    );
    expect(verify).toMatch(
      /<> 2 then\s*raise exception 'a city recompute lost its search_path setting'/,
    );
    expect(verify).toMatch(
      /schedule = '44 \*\/2 \* \* \*'\) then\s*raise exception 'city_trust_recompute is not scheduled'/,
    );
  });
});
