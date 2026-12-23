import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  'supabase/migrations/99991798045623_city_pilot_commit_time_budget.sql',
  'utf8',
).replace(/^\s*--.*$/gm, '');

describe('city pilot commit time budget', () => {
  it('commits one city per call and stops after 2.5 s or when nothing is left', () => {
    expect(sql).toContain('public.commit_city_staging_batch(1)');
    expect(sql).not.toMatch(/commit_city_staging_batch\((?!1\))/);
    expect(sql).toMatch(
      /exit when v_n = 0 or clock_timestamp\(\) - v_start > interval '2\.5 seconds'/,
    );
  });

  it('keeps the lease checks and reports failures', () => {
    expect(sql).toContain("raise exception 'stale city ingestion lease'");
    expect(sql).toContain('city_ingestion_pilot_lease_valid(p_lease_token)');
    expect(sql).toContain("'items_failed', v_failed");
  });
});
