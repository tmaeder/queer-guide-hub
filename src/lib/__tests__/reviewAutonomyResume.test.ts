import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  'supabase/migrations/99991798035775_review_autonomy_resume.sql',
  'utf8',
).replace(/^\s*--.*$/gm, '');

describe('review_autonomy resume', () => {
  it('defers the ingestion dispatch inside the autonomy pass', () => {
    expect(sql).toMatch(/perform set_config\('app\.ingestion_defer_dispatch', 'on', true\)/);
  });

  it('indexes logo_quality_jobs by entity_id', () => {
    expect(sql).toMatch(/on public\.logo_quality_jobs \(entity_id\)/);
  });

  it('schedules the batch the measurement fits under the 110 s timeout', () => {
    expect(sql).toContain("statement_timeout=''110s''");
    expect(sql).toContain('run_review_autonomy(150,false)');
    expect(sql).not.toMatch(/run_review_autonomy\(1000/);
  });

  it('re-enables the registry row and resets the failure count', () => {
    const upd = sql.slice(
      sql.indexOf('update public.admin_automations'),
      sql.indexOf("where slug = 'review_autonomy'"),
    );
    expect(upd).toContain('enabled = true');
    expect(upd).toContain('consecutive_failures = 0');
  });
});
