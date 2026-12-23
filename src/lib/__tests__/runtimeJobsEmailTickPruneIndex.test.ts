import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards 99991798027090: run_email_dispatch_tick prunes its finished jobs every
 * minute with `dedupe_key like 'email\_tick:%'`. A partial index with that exact
 * predicate turns the prune from 162,793 blocks (7.8 s) into 15 (85 ms). The
 * planner only uses it when the query repeats the predicate, so the two must
 * stay byte-identical.
 */
const DIR = join(process.cwd(), 'supabase/migrations');
const strip = (s: string) =>
  s
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('--'))
    .join('\n');
const read = (f: string) => strip(readFileSync(join(DIR, f), 'utf8'));
const sql = read('99991798027090_runtime_jobs_email_tick_prune_index.sql');
const PREDICATE = "dedupe_key like 'email\\_tick:%'";

describe('runtime_jobs email tick prune index', () => {
  it('builds a partial index on finished_at with the prune predicate', () => {
    expect(sql).toContain(
      `create index runtime_jobs_email_tick_finished_idx\n        on public.runtime_jobs (finished_at)\n        where ${PREDICATE};`,
    );
  });

  it('takes its lock with a short timeout and retries instead of aborting db push', () => {
    expect(sql).toMatch(/set local lock_timeout = '2s';/);
    expect(sql).toMatch(/exception when lock_not_available then/);
    expect(sql).toMatch(/perform pg_sleep\(2\);/);
  });

  it('verify block raises on both postconditions', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    expect(verify).toMatch(/and i\.indisvalid;/);
    expect(verify).toMatch(/raise exception 'P1 failed/);
    expect(verify).toMatch(/raise exception 'P2 failed/);
  });

  it('the latest definition of run_email_dispatch_tick prunes with the same predicate', () => {
    const files = readdirSync(DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const defining = files.filter(
      (f) => /email\\_tick:%/.test(read(f)) && /delete from public\.runtime_jobs/.test(read(f)),
    );
    expect(defining.length).toBeGreaterThan(0);
    const body = read(defining[defining.length - 1]);
    const prune = body.slice(body.indexOf('delete from public.runtime_jobs'));
    expect(prune.slice(0, 200)).toContain(PREDICATE);
    expect(prune.slice(0, 200)).toContain("finished_at < now() - interval '1 day'");
  });
});
