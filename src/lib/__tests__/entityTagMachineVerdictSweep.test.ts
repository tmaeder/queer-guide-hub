import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 99991798228656: proposals queued before a new venue's source row
 * existed are decided later by a 15-minute sweep. Comment lines are stripped
 * so the header cannot satisfy an assertion.
 */
const sql = readFileSync(
  join(__dirname, '../../../supabase/migrations/99991798228656_entity_tag_machine_verdict_sweep.sql'),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const fn = sql.slice(
  sql.indexOf('create or replace function api_private.run_entity_tag_machine_verdicts('),
  sql.indexOf('\n$$;'),
);

describe('entity tag machine verdict sweep', () => {
  it('only touches open, unreviewed, unheld proposals and reads the shared verdict', () => {
    expect(fn).toContain('api_private.entity_tag_machine_verdict(s.entity_type, s.entity_id, s.tag_id, s.metadata)');
    expect(fn).toContain("s.status = 'pending' and s.reviewed_by is null");
    expect(fn).toMatch(/\?\| array\['manual_hold'[\s\S]*'hard_blocker'\]/);
    expect(fn).toContain('continue when r.verdict is null');
  });

  it('rejects contradicted rows and applies confirmed ones through the tag writer', () => {
    expect(fn).toMatch(/r\.verdict = 'reject' then\s+update public\.tag_suggestions set status = 'rejected'/);
    expect(fn).toContain("set_config('app.entity_tag_mode', 'legacy', true)");
    expect(fn).toMatch(/raise exception 'tag writer did not keep %'/);
    expect(fn).toContain("set status = 'auto_approved'");
  });

  it('is scheduled with a registry row in the same file', () => {
    expect(sql).toContain("'entity_tag_machine_verdicts'");
    expect(sql).toMatch(/cron\.schedule\('entity_tag_machine_verdicts', '11-56\/15 \* \* \* \*'/);
    expect(sql).toContain("raise exception 'P2 failed");
    expect(sql).toContain("raise exception 'P3 failed");
  });
});
