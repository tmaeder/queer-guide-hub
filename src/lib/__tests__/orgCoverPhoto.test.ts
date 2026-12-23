import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Organization cover photos (99991797970906 + org-imagery). The apply arm was
 * exercised behaviourally on prod in a rolled-back transaction (writes
 * cover_image_url, links the asset as 'organization', refuses a safety-gated
 * org and an empty url). These assertions keep a later restatement of
 * `_apply_review_value` or the work list from dropping the safety half.
 */

const strip = (src: string) =>
  src
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n');

const sql = strip(
  readFileSync(
    join(process.cwd(), 'supabase/migrations/99991797970906_org_cover_photo_backfill.sql'),
    'utf8',
  ),
);
const fn = readFileSync(join(process.cwd(), 'supabase/functions/org-imagery/index.ts'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .split('\n')
  .map((l) => l.replace(/\/\/.*$/, ''))
  .join('\n');

const arm = sql.slice(sql.indexOf("when 'org_cover' then"), sql.indexOf('$arm$;'));

describe('org_cover apply arm', () => {
  it('refuses an empty url', () => {
    expect(arm).toMatch(
      /nullif\(btrim\(coalesce\(v_val->>'url', ''\)\), ''\) is null then\s+raise exception/,
    );
  });

  it('refuses a safety-gated, merged or venue-identity organization BEFORE writing', () => {
    const guard = arm.indexOf('coalesce(o.safety_gated, false)');
    const write = arm.indexOf('update public.organizations set cover_image_url');
    expect(guard).toBeGreaterThan(-1);
    expect(write).toBeGreaterThan(guard);
    expect(arm).toContain('o.duplicate_of_id is not null');
    expect(arm).toContain("coalesce(o.roles, '{}') = '{venue}'");
    expect(arm.slice(guard, write)).toMatch(/raise exception[\s\S]*errcode = '22023'/);
  });

  it('links the asset to the organization, not the venue', () => {
    expect(arm).toContain("'organization', p_entity_id, 'cover'");
    expect(arm).not.toContain("'venue'");
  });

  it('is patched in exactly once, never restated', () => {
    expect(sql).toContain('pg_get_functiondef');
    expect(sql).toMatch(
      /<> 1 then\s+raise exception '_apply_review_value: anchor not found exactly once'/,
    );
    expect(sql).not.toMatch(/create or replace function public\._apply_review_value/i);
  });

  it('registers the field review-only (not batchable)', () => {
    expect(sql).toMatch(
      /'organization', 'cover_photo', 'Organization photo', 'organizations', null, 'org_cover', 'value', '\{\}'::jsonb, true, false/,
    );
  });
});

describe('org-imagery work list', () => {
  const cands = sql.slice(
    sql.indexOf('function public.org_imagery_candidates'),
    sql.indexOf('revoke all on function public.org_imagery_candidates'),
  );

  it('excludes gated, merged, inactive and venue-identity organizations', () => {
    for (const p of [
      'o.duplicate_of_id is null',
      "o.status = 'active'",
      'not coalesce(o.safety_gated, false)',
      "not (o.primary_venue_id is not null and coalesce(o.roles, '{}') = '{venue}')",
    ])
      expect(cands).toContain(p);
  });

  it('remembers attempts and skips open proposals', () => {
    expect(cands).toContain("interval '90 days'");
    expect(cands).toContain("q.entity_type = 'organization'");
  });

  it('the function re-applies the filters to a slug call and checks pixels for people', () => {
    expect(fn).toContain(".eq('safety_gated', false)");
    expect(fn).toContain(".eq('status', 'active')");
    // An unavailable people check is a failure, never a refusal or a pass.
    expect(fn).toMatch(/persons === null\) \{ unavailable = true/);
    expect(fn).toMatch(/if \(unavailable\) \{\s+fail\(o, 'people_check_unavailable'/);
    expect(fn).toContain('persons >= PERSON_MIN_SCORE');
    expect(fn).toContain("entity_type: 'organization'");
  });
});
