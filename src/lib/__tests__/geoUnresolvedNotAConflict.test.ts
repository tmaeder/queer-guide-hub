import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  join(
    process.cwd(),
    'supabase/migrations/99991796072315_geo_unresolved_classification_not_a_conflict.sql',
  ),
  'utf8',
)
  .replace(/^\s*--.*$/gm, '')
  .toLowerCase();
const issue = sql.slice(
  sql.indexOf('create or replace function public.geo_cms_classification_issue'),
  sql.indexOf('create or replace function api_private.run_geo_reverify_review_backlog'),
);
const runner = sql.slice(
  sql.indexOf('create or replace function api_private.run_geo_reverify_review_backlog'),
  sql.indexOf('do $verify$'),
);

describe('99991796072315: unresolved place class is missing evidence, not a conflict', () => {
  it('keeps non_city and review as conflicts and drops unresolved', () => {
    expect(issue).toContain("->>'status' in ('non_city','review')");
    expect(issue).not.toContain("'unresolved'");
  });
  it('re-verifies only cities whose country agrees and whose audit is not a conflict', () => {
    expect(runner).toContain("coalesce(v.checks->>'country_match','') = 'true'");
    expect(runner).toContain('::numeric <= 50000');
    expect(runner).toContain("not in ('non_city','review')");
    expect(runner).toContain("v.status in ('review','stale')");
  });
  it('writes nothing to the city itself and never calls the staff-only reconcile', () => {
    expect(runner).not.toMatch(/update\s+public\.cities/);
    expect(runner).not.toContain('reconcile_admin_review_cases');
    expect(runner).toContain('perform api_private.geo_cms_verify(v_id)');
  });
  it('is bounded and server-only', () => {
    expect(runner).toContain('least(coalesce(p_limit, 120), 500)');
    expect(sql).toMatch(
      /revoke all on function api_private\.run_geo_reverify_review_backlog\(integer\) from public, anon, authenticated/,
    );
    expect(sql).toContain("statement_timeout=''110s''");
  });
});

describe('99991796072559: the backlog runner logs its repairs', () => {
  const log = readFileSync(
    join(process.cwd(), 'supabase/migrations/99991796072559_geo_reverify_log_repairs.sql'),
    'utf8',
  )
    .replace(/^\s*--.*$/gm, '')
    .toLowerCase();
  it('writes an autonomy_ repair per place and still never touches the audit status', () => {
    expect(log).toContain("'autonomy_geo_unresolved_reverified'");
    expect(log).toContain('insert into public.admin_review_repairs');
    expect(log).not.toMatch(/update\s+public\.cities/);
    expect(log).toContain("not in ('non_city','review')");
  });
});

describe('99991796073730: classification on a content-bearing place is not a review issue', () => {
  const m = readFileSync(
    join(process.cwd(), 'supabase/migrations/99991796073730_geo_classification_content_places.sql'),
    'utf8',
  )
    .replace(/^\s*--.*$/gm, '')
    .toLowerCase();
  const issue = m.slice(
    m.indexOf('create or replace function public.geo_cms_classification_issue'),
    m.indexOf('create or replace function api_private.run_geo_reverify_review_backlog'),
  );
  const runner = m.slice(
    m.indexOf('create or replace function api_private.run_geo_reverify_review_backlog'),
    m.indexOf('do $verify$'),
  );
  it('exempts only the four classification reasons, and only with live content', () => {
    for (const r of [
      "'administrative area; settlement identity needs corroboration'",
      "'geonames section of populated place; independent municipal status needs corroboration'",
      "'settlement and subdivision classifications conflict'",
      "'explicit subdivision classification; not an independent city'",
    ])
      expect(issue, r).toContain(r);
    expect(issue).toContain('from public.venues v where v.city_id = c.id');
    expect(issue).not.toContain('identifier describes a non-settlement');
    expect(issue).not.toContain("'unresolved'");
  });
  it('selects by the verifier itself, keeps the country guards and the repair log', () => {
    expect(runner).toContain('public.geo_cms_classification_issue(g.id) is null');
    expect(runner).toContain("coalesce(v.checks->>'country_match','') = 'true'");
    expect(runner).toContain("'autonomy_geo_unresolved_reverified'");
    expect(runner).not.toMatch(/update\s+public\.cities/);
  });
});

describe('99991796074133: classification is never a review issue, content or not', () => {
  const m = readFileSync(
    join(
      process.cwd(),
      'supabase/migrations/99991796074133_geo_classification_never_a_review_issue.sql',
    ),
    'utf8',
  )
    .replace(/^\s*--.*$/gm, '')
    .toLowerCase();
  const issue = m.slice(m.indexOf('create or replace function'), m.indexOf('do $verify$'));
  it('exempts the four classification reasons without a content condition', () => {
    expect(issue).toContain(
      "coalesce(c.field_provenance->'city_place_audit'->>'reason', '') <> all (array[",
    );
    expect(issue).not.toContain('public.venues');
  });
  it('still flags non-settlement identifiers and keeps a live positive control', () => {
    expect(issue).not.toContain('identifier describes a non-settlement');
    expect(m).toContain("raise exception 'p4 failed");
  });
});

describe('99991796080349: the backlog also re-verifies never-checked countries', () => {
  const m = readFileSync(
    join(process.cwd(), 'supabase/migrations/99991796080349_geo_reverify_unchecked_country.sql'),
    'utf8',
  )
    .replace(/^\s*--.*$/gm, '')
    .toLowerCase();
  it('selects country_match true or null, never false', () => {
    expect(m).toContain("coalesce(v.checks->>'country_match','true') = 'true'");
    expect(m).not.toContain("coalesce(v.checks->>'country_match','') = 'true'");
  });
  it('keeps the verifier guard, the repair log and the comment-stripped self-check', () => {
    expect(m).toContain('public.geo_cms_classification_issue(g.id) is null');
    expect(m).toContain("'autonomy_geo_unresolved_reverified'");
    expect(m).toContain('regexp_replace(pg_get_functiondef(');
  });
});
