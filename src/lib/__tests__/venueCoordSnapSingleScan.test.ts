import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(
  join(
    process.cwd(),
    'supabase/migrations/99991798014232_venue_coord_snap_single_scan_offpeak.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

describe('venue_coord_snap single scan, off the 06:30 slot', () => {
  it('scans venues_misplaced once into a temp table', () => {
    expect(sql).toContain('CREATE TEMP TABLE _venue_misplaced ON COMMIT DROP AS');
    expect(sql).toContain("v_new := replace(v_new, a2, 'FROM _venue_misplaced m');");
    expect(sql).toContain('SELECT count(*) - v_changed INTO v_examined FROM _venue_misplaced;');
  });

  it('refuses an anchor that does not match exactly once', () => {
    expect(sql).toMatch(/if n <> 1 then\s+raise exception/);
  });

  it('moves the job to 10:17 UTC, off the :30 cluster and before the 13-22 UTC peak', () => {
    expect(sql).toMatch(/cron_reschedule_logged\(\s*'venue_coord_snap', '17 10 \* \* \*'/);
    expect(sql).toContain("schedule <> '17 10 * * *'");
  });
});
