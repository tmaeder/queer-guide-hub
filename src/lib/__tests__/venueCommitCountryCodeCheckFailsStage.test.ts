import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 99991797928736: a venues_country_iso2_check rejection fails the venue
 * commit stage again. Classified as expected, it let a systemic fault reject
 * 152 valid 'NL' venues for eight hours (2026-12-21) without pausing the
 * queue. Comment lines are stripped so the header cannot satisfy an assertion.
 */
const root = join(__dirname, '../../..');
const sql = readFileSync(
  join(root, 'supabase/migrations/99991797928736_venue_commit_country_code_check_fails_stage.sql'),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('end $patch$'));
const verify = sql.slice(sql.indexOf('do $verify$'), sql.indexOf('end $verify$'));

describe('venue commit country-code check fails the stage', () => {
  it('removes exactly the iso2 classification from the live definition', () => {
    expect(patch).toContain('venues_country_iso2_check');
    expect(patch).toMatch(/<> 1 then\s+raise exception/);
    expect(patch).toContain("execute replace(v_def, v_old, '')");
    expect(sql).not.toMatch(/create or replace function public\.commit_venue_staging_batch/i);
  });

  it('verifies the class is gone and the other classes stay', () => {
    expect(verify).toMatch(
      /position\('venues_country_iso2_check' in v_code\) > 0 then\s+raise exception/,
    );
    expect(verify).toContain('Choose an active venue_category term:%');
    expect(verify).toContain('Matching content already exists%');
    expect(verify.match(/^\s+raise exception '/gm)).toHaveLength(2);
  });
});
