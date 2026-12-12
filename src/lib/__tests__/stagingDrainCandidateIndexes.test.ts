/**
 * Guard for 99991797067435-37: three partial indexes on ingestion_staging, one
 * per staging-drain work list, and 99991797067439, which re-enables the seven
 * drains that auto-paused when those work lists timed out.
 *
 * A partial index only helps while its predicate is implied by the query's
 * WHERE clause. If someone edits a stage's selector and the predicate no
 * longer matches, the planner silently falls back to the 25k-block heap scan
 * that took the drains down. So each test reads the stage's own selector and
 * the index predicate together. Comment lines are stripped from both sides.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../..');
const read = (p: string) =>
  readFileSync(resolve(root, p), 'utf8')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--') && !line.trimStart().startsWith('//'))
    .join('\n');

const mig = (v: string) => read(`supabase/migrations/${v}`);
const VALIDATE = mig('99991797067435_staging_validate_candidates_index.sql');
const DEDUP = mig('99991797067436_staging_dedup_candidates_index.sql');
const REVIEW = mig('99991797067437_staging_review_candidates_index.sql');
const REENABLE = mig('99991797067439_reenable_stuck_staging_drains.sql');

const indexWhere = (sql: string) => {
  const m = sql.match(
    /on public\.ingestion_staging \(entity_type, created_at\)\s+where ([\s\S]*?);/,
  );
  expect(m, 'index definition not found').not.toBeNull();
  return m![1].replace(/\s+/g, ' ').trim();
};

describe('staging drain work-list indexes', () => {
  it('validate index matches the pipeline-validate selector', () => {
    const src = read('supabase/functions/pipeline-validate/index.ts');
    const sel = src.slice(
      src.indexOf(".from('ingestion_staging')"),
      src.indexOf('.limit(batchSize)'),
    );
    expect(sel).toContain(".eq('ai_validation_status', 'pending')");
    expect(sel).toContain(".eq('disposition', 'pending')");
    expect(sel).toContain(".not('normalized_data', 'is', null)");
    expect(sel).toContain(".order('created_at', { ascending: true })");
    expect(indexWhere(VALIDATE)).toBe(
      "ai_validation_status = 'pending' and disposition = 'pending' and normalized_data is not null",
    );
  });

  it('dedup index matches the pipeline-deduplicate selector', () => {
    const src = read('supabase/functions/pipeline-deduplicate/index.ts');
    const start = src.indexOf(
      ".from('ingestion_staging')\n      .select('id, source_name, normalized_data",
    );
    expect(start).toBeGreaterThan(-1);
    const sel = src.slice(start, src.indexOf('.limit(batchSize)', start));
    expect(sel).toContain(".eq('ai_validation_status', 'approved')");
    expect(sel).toContain(".eq('dedup_status', 'pending')");
    expect(sel).toContain(".eq('disposition', 'pending')");
    expect(indexWhere(DEDUP)).toBe(
      "ai_validation_status = 'approved' and dedup_status = 'pending' and disposition = 'pending'",
    );
  });

  it('review index covers both review_status arms of the candidates RPC', () => {
    expect(indexWhere(REVIEW)).toBe(
      "ai_validation_status = 'approved' and disposition = 'pending' and review_status in ('pending_review', 'auto')",
    );
  });

  it('each index is its own file, built under a bounded lock wait, and verified', () => {
    for (const sql of [VALIDATE, DEDUP, REVIEW]) {
      expect(sql.match(/create index/gi)).toHaveLength(1);
      expect(sql).toContain("set local lock_timeout = '2s'");
      expect(sql).toMatch(
        /exception when lock_not_available then\s*if v_attempt >= 20 then\s*raise;/,
      );
      expect(sql).toMatch(
        /if not exists \([\s\S]*?\) then\s*raise exception '\w+ was not created';/,
      );
    }
  });
});

describe('re-enabling the stuck drains', () => {
  const slugs = [
    'mp_drain_validate',
    'vn_drain_validate',
    'mp_drain_dedup',
    'vn_drain_dedup',
    'mp_drain_review',
    'vn_drain_review',
    'city_drain_review',
  ];

  it('names all seven drains in both the change and the verify block', () => {
    const change = REENABLE.slice(0, REENABLE.indexOf('do $verify$'));
    const verify = REENABLE.slice(REENABLE.indexOf('do $verify$'));
    for (const s of slugs) {
      expect(change).toContain(`'${s}'`);
      expect(verify).toContain(`'${s}'`);
    }
  });

  it('resets the failure count and schedules the tracked command', () => {
    expect(REENABLE).toContain(
      'set enabled = true, consecutive_failures = 0, consecutive_partials = 0',
    );
    expect(REENABLE).toContain('public.admin_automation_effective_command(r.slug, r.command)');
    expect(REENABLE).toContain('perform cron.schedule(r.jobname, r.schedule, v_cmd)');
    expect(REENABLE).not.toMatch(/sync_automations_to_cron\s*\(/);
  });

  it('fails the migration if a drain is left off, unscheduled or untracked', () => {
    expect(REENABLE).toMatch(
      /not a\.enabled or j\.jobid is null or not j\.active\s*or j\.command not like 'SELECT public\.admin_automation_run_begin\(%'\);\s*if v_bad is not null then\s*raise exception/,
    );
  });
});
