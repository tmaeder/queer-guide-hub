import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Venue dedup round 2 (99991797772525): same name at the same house number is one
 * venue even when neither row shares a phone or website. Measured 565 such pairs; with
 * the vetoes below, 409, and hand-read samples were all the same venue.
 *
 * Assertions run over COMMENT-STRIPPED SQL: the header quotes several of the phrases.
 */
const FILE = join(
  process.cwd(),
  'supabase',
  'migrations',
  '99991797772525_venue_place_name_dedup.sql',
);
const sql = readFileSync(FILE, 'utf8')
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const identity = (() => {
  const start = sql.indexOf(
    'create or replace function api_private.venue_premises_contact_identity',
  );
  expect(start).toBeGreaterThanOrEqual(0);
  return sql.slice(start, sql.indexOf('end $$;', start));
})();

describe('venue_premises_contact_identity v3', () => {
  it('categories only need to be compatible; hotel never matches bar', () => {
    expect(sql).toMatch(
      /a in \('bar', 'club', 'cruising'\) and b in \('bar', 'club', 'cruising'\)/,
    );
    expect(sql).not.toMatch(/'hotel', 'bar'|'bar', 'hotel'/);
    expect(identity).toMatch(
      /if not api_private\.venue_categories_compatible\(v_ca, v_cb\) then return false/,
    );
  });

  it('keeps every contradiction veto', () => {
    expect(identity).toMatch(/v_ga <> v_gb then return false/);
    expect(identity).toMatch(/v_pa <> v_pb then return false/);
    expect(identity).toMatch(/v_ha <> v_hb then return false/);
    expect(identity).toMatch(/v_ua <> v_ub then return false/);
    expect(identity).toMatch(/v_da <> v_db and not v_ph then return false/);
  });

  it('without a shared contact: both house numbers present, name equal or one edit at >= 6', () => {
    expect(identity).toMatch(/if v_ha is null or v_hb is null then return false/);
    expect(identity).toMatch(
      /least\(length\(v_fa\), length\(v_fb\)\) >= 6 and extensions\.levenshtein\(v_fa, v_fb\) <= 1/,
    );
  });

  it('without a shared contact: the street agrees or the points are within 150 m', () => {
    expect(identity).toMatch(/word_similarity\(v_sa, v_sb\)[\s\S]*>= 0\.5/);
    expect(identity).toMatch(/return coalesce\(v_dm < 150, false\)/);
  });

  it('a shared rare domain alone still needs the same premises', () => {
    expect(identity).toMatch(
      /if not v_ph and not api_private\.same_venue_premises\(a, b\) then return false/,
    );
  });

  it('prefilters the sweep arm so a popular house number cannot blow the batch budget', () => {
    expect(sql).toMatch(
      /right\(array_to_string\(a\.core_tokens,''\),3\)=right\(array_to_string\(b\.core_tokens,''\),3\)\)\s+and api_private\.venue_premises_contact_identity/,
    );
    expect(sql).toMatch(/if v_n <> 1 then\s+raise exception 'sweep premises arm anchor/);
  });

  it('postconditions raise', () => {
    for (const p of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6']) {
      expect(sql).toMatch(new RegExp(`raise exception '${p} failed`));
    }
  });
});
