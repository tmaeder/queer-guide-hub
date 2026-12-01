import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(process.cwd(), 'supabase/migrations');
const file = readdirSync(dir).find((f) => /_data_invariants\.sql$/.test(f));
const sql = file ? readFileSync(join(dir, file), 'utf8').replace(/^\s*--.*$/gm, '') : '';
const health = readFileSync(join(process.cwd(), 'scripts/check-pipeline-health.mjs'), 'utf8');

const SLUGS = [
  'venue_far_from_city',
  'event_ended_still_active',
  'city_cover_shared',
  'venue_cross_country_merge',
  'venue_country_ne_city',
  'event_end_before_start',
  'city_qid_shared',
  'venue_merge_chain',
];

describe('data invariants migration', () => {
  it('exists', () => expect(file).toBeTruthy());

  it('registers and implements every check', () => {
    for (const slug of SLUGS) {
      expect(sql).toContain(`('${slug}'`); // registry row
      expect(sql).toContain(`perform 'check:${slug}'`); // block marker survives comment strip
    }
  });

  it('never merges venues automatically', () => {
    const body = sql.slice(
      sql.indexOf('check:venue_cross_country_merge'),
      sql.indexOf('check:venue_country_ne_city'),
    );
    expect(body).not.toMatch(/update\s+public\.venues/i);
  });

  it('nearest-city repair is bounded to 25 km and the same country', () => {
    const body = sql.slice(
      sql.indexOf('check:venue_far_from_city'),
      sql.indexOf('check:event_ended_still_active'),
    );
    expect(body).toMatch(/<\s*25000/);
    expect(body).toMatch(/c2\.country_id\s*=\s*v\.country_id/);
    // re-link only when the address names the new city and not the current one
    expect(body.match(/city_name_key\(/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it('event check uses the end date, not only the start date', () => {
    const body = sql.slice(
      sql.indexOf('check:event_ended_still_active'),
      sql.indexOf('check:city_cover_shared'),
    );
    expect(body).toMatch(/coalesce\(\s*e\.end_date\s*,\s*e\.start_date\s*\)/i);
  });

  it('shared city covers are marked for replacement, never hidden', () => {
    const body = sql.slice(
      sql.indexOf('check:city_cover_shared'),
      sql.indexOf('check:venue_cross_country_merge'),
    );
    expect(body).not.toContain('image_flagged = true');
    expect(body).toContain('shared_cover');
  });

  it('signals are service_role only', () => {
    expect(sql).toMatch(
      /revoke all on function public\.data_invariant_signals\(\) from public, anon, authenticated/i,
    );
  });

  it('health check is wired before the terminal exit', () => {
    const at = health.indexOf('rpc/data_invariant_signals');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(health.lastIndexOf('process.exit(1)'));
  });
});
