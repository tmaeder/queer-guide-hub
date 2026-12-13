import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards the 2026-12-13 ingestion recovery (99991797176362-68): the causes of
 * the event/venue/marketplace/news queue, personality_auto_promote, Out x Out,
 * staging_geocode and Pride Places pauses. Comment lines are stripped so a
 * header that quotes a statement cannot satisfy an assertion about it.
 */
const root = join(__dirname, '../../..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const code = (s: string) =>
  s
    .split('\n')
    .filter((l) => !/^\s*(--|\/\/|\*)/.test(l))
    .join('\n');
const migration = code(
  read('supabase/migrations/99991797176368_ingestion_automation_recovery.sql'),
);
const worker = code(read('supabase/functions/ingestion-domain-worker/index.ts'));

describe('ingestion automation recovery', () => {
  it('runs SQL stages on a direct connection before the 8s PostgREST path', () => {
    const direct = worker.indexOf('runSqlStageDirect(dbUrl');
    const rpc = worker.indexOf("db.rpc('run_ingestion_domain_sql_stage'");
    expect(direct).toBeGreaterThan(0);
    expect(direct).toBeLessThan(rpc);
  });

  it('records transient stage failures as partial, in both finalize paths', () => {
    expect(worker.match(/status: runStatus\(/g)).toHaveLength(2);
    expect(worker).not.toMatch(/status: result\.error \? 'error'/);
  });

  it('fires the editorial guard per row and skips refused personalities', () => {
    const fn = migration.slice(
      migration.indexOf('create or replace function public.run_personality_auto_promote'),
      migration.indexOf('create or replace function public.outxout_add_work'),
    );
    const immediate = fn.indexOf('immediate;');
    expect(immediate).toBeGreaterThan(0);
    expect(immediate).toBeLessThan(fn.indexOf('for s in'));
    expect(fn).toMatch(/exception when check_violation then\s+v_skipped := v_skipped \+ 1;/);
  });

  it('queues Out x Out tasks set-based and in chunks', () => {
    const finish = migration.slice(
      migration.indexOf('create or replace function public.outxout_finish_work'),
    );
    expect(finish).toContain('from jsonb_array_elements(coalesce(p_tasks');
    expect(finish).not.toMatch(/for task in/);
    const edge = code(read('supabase/functions/source-outxout/index.ts'));
    expect(edge).toContain('rpc("outxout_add_work"');
    expect(edge).not.toContain('p_tasks: result.tasks,');
  });

  it('runs Pride Places continuation at scanner priority', () => {
    expect(migration).toMatch(
      /jsonb_set\(action, '\{job,priority\}', to_jsonb\(10\)\)\s+where slug = 'prideplaces_scan_continue'/,
    );
  });

  it('only selects geocodable staging rows', () => {
    const geocode = code(read('supabase/functions/pipeline-geocode/index.ts'));
    expect(geocode).toContain("q.in('entity_type', GEOCODED_TYPES)");
  });
});
