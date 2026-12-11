import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards 99991796974517_community_submissions_fast_lane.sql and the chunked
 * staging insert in source-community-submissions.
 *
 * Submissions sat at "processing" for 12+ hours because (1) one 38-row staging
 * INSERT timed out and auto-paused the hourly stager, (2) the 6-hourly DAG that
 * staged them instead failed, and (3) the event queue claimed them FIFO behind
 * hundreds of feed rows.
 *
 * Assertions run on comment-stripped SQL: the header quotes the anchors.
 */

const ROOT = join(__dirname, '../../..');
const MIGRATIONS = join(ROOT, 'supabase/migrations');
const VERSION = '99991796974517';

const raw = (() => {
  const file = readdirSync(MIGRATIONS).find((f) => f.startsWith(VERSION) && f.endsWith('.sql'));
  if (!file) throw new Error(`no migration at ${VERSION}`);
  return readFileSync(join(MIGRATIONS, file), 'utf8');
})();
const sql = raw
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');
const statements = sql.slice(0, sql.indexOf('do $verify$'));
const verify = sql.slice(sql.indexOf('do $verify$'));

const fn = readFileSync(
  join(ROOT, 'supabase/functions/source-community-submissions/index.ts'),
  'utf8',
);

describe('community submissions fast lane', () => {
  it('patches the claim function instead of restating it', () => {
    expect(statements).toContain("pg_get_functiondef('public.claim_ingestion_domain_queue()'");
    expect(statements).not.toMatch(
      /create\s+or\s+replace\s+function\s+public\.claim_ingestion_domain_queue/i,
    );
    expect(statements).toMatch(/execute v_src;/);
  });

  it('puts community rows first in BOTH claim orderings, null-safe', () => {
    expect(statements).toContain("coalesce(s.source_type LIKE ''community%'',false) DESC,");
    expect(statements).toContain(
      "'ORDER BY c.last_claimed_at NULLS FIRST,' || v_prio || 'q.enqueued_at",
    );
    expect(statements).toContain(
      "'ORDER BY ' || v_prio || 'q.enqueued_at,q.staging_id LIMIT v_control.batch_size'",
    );
    // Domain round-robin must stay the outermost key.
    expect(statements).not.toContain("'ORDER BY ' || v_prio || 'c.last_claimed_at");
  });

  it('aborts when an anchor is not found exactly once', () => {
    expect(statements.match(/<> 1 then\s+raise exception/g)?.length).toBe(2);
  });

  it('re-enables the stager on a 10-minute schedule with run tracking', () => {
    expect(statements).toMatch(/set enabled = true,\s+schedule = '\*\/10 \* \* \* \*'/);
    expect(statements).toContain('public.admin_automation_effective_command(slug, action->>');
    expect(statements).toContain("perform cron.schedule(v_job, '*/10 * * * *', v_cmd);");
    expect(statements).not.toMatch(/sync_automations_to_cron/);
  });

  it('enqueues orphans only for community rows whose run has ended', () => {
    const ins = statements.slice(
      statements.indexOf('insert into api_private.ingestion_domain_queue'),
    );
    expect(ins).toContain("s.source_type like 'community%'");
    expect(ins).toContain('not api_private.ingestion_run_is_live(s.pipeline_run_id)');
    expect(ins).toContain('on conflict (staging_id) do nothing');
  });

  it('is soft on a missing registry row (CI snapshots have none)', () => {
    const sched = statements.slice(statements.indexOf('do $sched$'));
    expect(sched).toMatch(/if v_cmd is null then\s+raise notice '[^']*';\s+return;/);
    expect(sched.slice(0, sched.indexOf('$sched$;'))).not.toMatch(/raise exception/);
    expect(verify).toMatch(
      /if exists \(select 1 from public\.admin_automations\s+where slug = 'cm_fill_community'/,
    );
  });

  it('strips comments before searching function definitions', () => {
    expect(statements).toMatch(/v_code text := regexp_replace\(pg_get_functiondef/);
    expect(verify).toMatch(/v_src text := regexp_replace\(pg_get_functiondef/);
  });

  it('postconditions raise on each failure', () => {
    expect(verify.match(/raise exception 'P[123] failed/g)?.length).toBe(3);
    expect(verify).toMatch(/\) <> 2 then\s+raise exception 'P1 failed/);
  });

  it('the edge function stages in chunks and keeps going past a failed chunk', () => {
    expect(fn).toMatch(/const STAGE_CHUNK = 10\b/);
    expect(fn).toMatch(/for \(let i = 0; i < stagingRows\.length; i \+= STAGE_CHUNK\)/);
    expect(fn).toMatch(/chunkErrors\.push\(insErr\.message\)\s+continue/);
    // Only chunks that staged are marked processing.
    expect(fn).toMatch(/\.update\(\{ status: 'processing' \}\)\s+\.in\('id', idsChunk\)/);
    expect(fn).not.toMatch(/\.insert\(stagingRows\)/);
  });
});
