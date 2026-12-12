import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION = '99991797104883_venue_unlocated_safety_hold_release';
const raw = readFileSync(join(process.cwd(), 'supabase/migrations', `${MIGRATION}.sql`), 'utf8');

// Strip full-line comments: the header explains the old state in prose, so an
// assertion over the raw file can pass on the comment with the statement gone.
const sql = raw
  .split('\n')
  .filter((line) => !/^\s*--/.test(line))
  .join('\n');

const verifyAt = sql.indexOf('do $verify$');
const repair = sql.slice(0, verifyAt);
const verify = sql.slice(verifyAt);

const SIX = [
  'ee2c851e-d510-43dd-a2ac-18ee6af7ed73',
  '97e67047-9cd5-462f-8bf0-79dbfece7148',
  'ea3ab29b-9a4f-4c6a-baff-99aeff5bca9f',
  'c21a5ce3-2e67-434c-b50c-2c77e6b05e20',
  'c082074b-a8b3-4104-a41b-34cca82c1911',
  '4852035c-7f6a-410c-ba43-3d454e8c050e',
];

describe(MIGRATION, () => {
  it('has a repair half and a verify half', () => {
    expect(verifyAt).toBeGreaterThan(0);
    expect(repair).toMatch(/update public\.venues v/);
  });

  it('targets exactly the six venues, in both halves', () => {
    for (const id of SIX) {
      expect(repair).toContain(`'${id}'`);
      expect(verify).toContain(`'${id}'`);
    }
    const ids = repair.match(/'[0-9a-f]{8}-[0-9a-f-]{27}'/g) ?? [];
    expect(new Set(ids).size).toBe(SIX.length);
  });

  it('recomputes the gate from venue_is_safety_gated(), never a literal', () => {
    expect(repair).toMatch(
      /set safety_gated = public\.venue_is_safety_gated\(v\.country_id, v\.city_id, v\.category\)/,
    );
    expect(repair).not.toMatch(/safety_gated\s*=\s*(false|true)\b/);
  });

  it('archives in the same statement, so releasing the hold publishes nothing', () => {
    const update = repair.slice(
      repair.indexOf('update public.venues v'),
      repair.indexOf('get diagnostics'),
    );
    // Anchored as SET items: `v.review_status = 'archived'` also occurs inside
    // the stamp's CASE, which would satisfy a bare match with the SET deleted.
    expect(update).toMatch(/^\s+review_status = 'archived',$/m);
    expect(update).toMatch(/^\s+seo_indexable = false,$/m);
  });

  it('keeps the prior state so the archive is reversible', () => {
    expect(repair).toMatch(/'safety_hold_released'/);
    expect(repair).toMatch(/'from', v\.safety_gated/);
    expect(repair).toMatch(
      /'archived', jsonb_build_object\(\s*'review_status', v\.review_status,\s*'seo_indexable', v\.seo_indexable\)/,
    );
    // An earlier nonvenue decision on an already-archived row is not overwritten.
    expect(repair).toMatch(/when v\.review_status = 'archived' then '\{\}'::jsonb/);
  });

  it('does not write the city text, which would re-link a detached city', () => {
    const update = repair.slice(
      repair.indexOf('update public.venues v'),
      repair.indexOf('get diagnostics'),
    );
    const set = update.slice(0, update.indexOf('where v.id'));
    expect(set).not.toMatch(/\b(city|country|state|city_id|country_id)\s*=/);
  });

  it('skips rows that have since been located, merged or made cruising', () => {
    const where = repair.slice(
      repair.indexOf('where v.id = any (v_ids)'),
      repair.indexOf('get diagnostics'),
    );
    for (const pred of [
      'v.duplicate_of_id is null',
      'v.country_id is null',
      'v.city_id is null',
      'v.safety_gated',
      "coalesce(v.category, '') <> 'cruising'",
    ]) {
      expect(where).toContain(pred);
    }
  });

  it('raises when any of the six still drifts or is published unlocated', () => {
    expect(verify).toMatch(
      /safety_gated is distinct from\s+public\.venue_is_safety_gated\(v\.country_id, v\.city_id, v\.category\);\s+if v_bad <> 0 then\s+raise exception 'P1 failed/,
    );
    expect(verify).toMatch(
      /and v\.review_status is distinct from 'archived';\s+if v_bad <> 0 then\s+raise exception 'P2 failed/,
    );
    expect(verify).not.toMatch(/where false|if \(?false\)? then/);
  });
});
