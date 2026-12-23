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

const fnBody = sql.slice(sql.indexOf('as $function$'), sql.indexOf('$function$;'));

describe('venue_coord_snap: single statement, off the 06:30 slot', () => {
  it('does the nearest-city lookup only for venues without a usable address', () => {
    expect(fnBody).not.toContain('venues_misplaced(');
    expect(fnBody).toMatch(/AND NOT \(v\.address IS NOT NULL/);
    expect(fnBody).toContain('LEFT JOIN LATERAL');
  });

  it('keeps the venues_misplaced snap rules (>50 km, or a nearer other city)', () => {
    expect(fnBody).toContain('> 8000');
    expect(fnBody).toMatch(
      /b\.km_linked > 50\.0\s+OR \(n\.km IS NOT NULL AND n\.km < b\.km_linked\)/,
    );
  });

  it('runs as one statement (no SET prefix) at 10:17 UTC, in registry and cron.job', () => {
    expect(sql).toContain(
      "jsonb_set(action, '{command}', to_jsonb('SELECT public.run_venue_coord_snap();'::text))",
    );
    expect(sql).toContain(
      "cron.alter_job(v_jobid, command => 'SELECT public.run_venue_coord_snap();')",
    );
    expect(sql).toMatch(/cron_reschedule_logged\(\s*'venue_coord_snap', '17 10 \* \* \*'/);
    expect(sql).not.toMatch(/SET statement_timeout[^\n]*run_venue_coord_snap/i);
  });
});
