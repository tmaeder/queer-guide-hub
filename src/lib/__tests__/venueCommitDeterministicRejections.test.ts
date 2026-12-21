import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 99991797849315: venue rows whose own data can never commit (a
 * provider id owned by another venue, a retired category, a country that
 * disagrees with itself or the coordinates) are expected rejections, not
 * stage failures. Counted as failures, three such cohorts in a row
 * auto-pause venue_ingestion_queue and every venue import stops. Comment
 * lines are stripped so the header cannot satisfy an assertion.
 */
const root = join(__dirname, '../../..');
const code = (s: string) =>
  s
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');
const sql = code(
  readFileSync(
    join(root, 'supabase/migrations/99991797849315_venue_commit_deterministic_rejections.sql'),
    'utf8',
  ),
);
const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('end $patch$'));
const replacement = patch.slice(patch.indexOf('v_new constant text'), patch.indexOf('v_def text;'));
const verify = sql.slice(sql.indexOf('do $verify$'), sql.indexOf('end $verify$'));

describe('venue commit deterministic rejections', () => {
  it('patches the live body by an exact-once replacement, never a restatement', () => {
    expect(patch).toContain(
      "pg_get_functiondef('public.commit_venue_staging_batch(integer)'::regprocedure)",
    );
    expect(patch).toMatch(
      /\n\s+if \(length\(v_code\) - length\(replace\(v_code, v_old, ''\)\)\) \/ length\(v_old\) <> 1 then\s+raise exception/,
    );
    expect(patch).toContain('execute replace(v_def, v_old, v_new)');
    expect(sql).not.toMatch(/create or replace function public\.commit_venue_staging_batch/i);
  });

  it('keeps the identity-guard class and names every new class by SQLSTATE and message', () => {
    expect(replacement).toContain("SQLERRM LIKE 'Matching content already exists%'");
    expect(replacement).toContain(
      `SQLERRM LIKE 'duplicate key value violates unique constraint "venues_foursquare_id_key"%'`,
    );
    expect(replacement).toContain(
      `SQLERRM LIKE 'duplicate key value violates unique constraint "venues_tomtom_id_key"%'`,
    );
    expect(replacement).toContain("SQLERRM LIKE 'Choose an active venue_category term:%'");
    expect(replacement).toContain(
      `SQLERRM LIKE 'new row for relation "venues" violates check constraint "venues_country_iso2_check"%'`,
    );
    expect(replacement).toContain(
      "SQLERRM LIKE 'Venue country text (%) conflicts with linked country (%)'",
    );
    expect(replacement).toContain("SQLERRM LIKE 'Country % conflicts with coordinate country %'");
    // Each SQLSTATE gates its own messages; never a bare SQLSTATE test.
    expect(replacement.match(/SQLSTATE = '23505' AND \(/g)).toHaveLength(1);
    expect(replacement.match(/SQLSTATE = '23514' AND \(/g)).toHaveLength(1);
    expect(replacement).not.toMatch(/SQLSTATE = '23\d{3}'\s*(\)|OR|$)/);
  });

  it('does not classify a slug collision', () => {
    expect(replacement).not.toContain('venues_slug_unique');
  });

  it('verifies the patch and that every classified error is still raised', () => {
    for (const name of [
      'venues_foursquare_id_key',
      'venues_tomtom_id_key',
      'venues_country_iso2_check',
      'validate_managed_classification()',
      'assert_venue_country_text_consistency()',
      'assert_entity_location_consistency()',
    ]) {
      expect(verify).toContain(name);
    }
    // Statement-level raises only; the searched-for raise text is quoted inline.
    expect(verify.match(/^\s+raise exception '/gm)).toHaveLength(5);
  });
});
