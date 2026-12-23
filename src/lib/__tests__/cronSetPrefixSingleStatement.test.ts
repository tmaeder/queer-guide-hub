import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/99991798015806_cron_set_prefix_single_statement.sql'),
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

describe('cron SET prefix -> single statement', () => {
  it('only rewrites jobs whose cap is within the 120 s server default', () => {
    expect(sql).toMatch(/::int between 1 and 120\)/);
  });

  it('refuses a rewrite that still has two statements', () => {
    expect(sql).toMatch(/new_cmd ~ ';\.\*\\S'[\s\S]*raise exception/);
  });

  it('updates the registry before the live cron job, and verifies both', () => {
    expect(sql.indexOf('update public.admin_automations')).toBeLessThan(
      sql.indexOf('cron.alter_job'),
    );
    expect(sql).toContain("still SET-prefixed', v_bad");
    expect(sql).toContain('registry row(s) still SET-prefixed');
  });

  it('leaves the long jobs and the two covered elsewhere alone', () => {
    for (const j of [
      'venue_coord_snap',
      'gate_snapshots_refresh',
      'tag_medical_codes_sync',
      'news_trust_recompute',
    ]) {
      expect(sql).not.toContain(`'${j}'`);
    }
  });
});
