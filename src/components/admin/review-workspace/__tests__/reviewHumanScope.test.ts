import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { cohortKey, isBulkSafe, machineRecommendation } from '../reviewContracts';

const item = (over: Partial<ReviewItem> = {}): ReviewItem => ({
  id: '00000000-0000-0000-0000-000000000001',
  queue_type: 'news-quality',
  content_type: 'news_articles',
  title: 't',
  subtitle: 's',
  status: 'open',
  confidence_score: 0.9,
  created_at: '2026-11-30T00:00:00Z',
  source: 'x',
  entity_id: null,
  entity_table: null,
  has_diff: false,
  reporter_id: null,
  meta: {},
  risk_flags: {},
  source_label: 'News',
  risk: 'integrity',
  overdue: false,
  public_impact: false,
  can_reopen: false,
  ...over,
});

describe('cohort bulk never includes outing or safety rows', () => {
  it('allows a routine row', () => {
    expect(isBulkSafe(item())).toBe(true);
  });
  it.each([
    ['safety risk tier', { risk: 'safety' as const }],
    ['personality duplicate', { human_reason: 'personality_duplicate' as const }],
    ['accessibility reason', { human_reason: 'accessibility' as const }],
    ['confirm-gated row', { risk_flags: { requires_confirm: true } }],
    ['namesake flag', { risk_flags: { namesake: true } }],
    [
      'personality dedup pair',
      { queue_type: 'dedup-review', content_type: 'personality', risk_flags: {} },
    ],
    ['grouped case needing a target', { queue_type: 'review-case' }],
  ])('refuses a %s', (_label, over) => {
    expect(isBulkSafe(item(over))).toBe(false);
  });
  it('groups by source, record type and detector reason', () => {
    expect(cohortKey(item({ meta: { issue_code: 'A' } }))).not.toBe(
      cohortKey(item({ meta: { issue_code: 'B' } })),
    );
    expect(cohortKey(item({ id: 'x', meta: { issue_code: 'A' } }))).toBe(
      cohortKey(item({ id: 'y', meta: { issue_code: 'A' } })),
    );
  });
});

describe('machine recommendation uses the auto-approve bar', () => {
  it('approves strictly above 70 percent, rejects under 50, and accepts both score scales', () => {
    expect(machineRecommendation(item({ confidence_score: 0.8 }))).toBe('approve');
    expect(machineRecommendation(item({ confidence_score: 0.700001 }))).toBe('approve');
    expect(machineRecommendation(item({ confidence_score: 70.0001 }))).toBe('approve');
    expect(machineRecommendation(item({ confidence_score: 0.7 }))).toBeNull();
    expect(machineRecommendation(item({ confidence_score: 70 }))).toBeNull();
    expect(machineRecommendation(item({ confidence_score: 100 }))).toBe('approve');
    expect(machineRecommendation(item({ confidence_score: 0.49 }))).toBe('reject');
    expect(machineRecommendation(item({ confidence_score: 0.6 }))).toBeNull();
    expect(machineRecommendation(item({ confidence_score: null }))).toBeNull();
    for (const confidence_score of [NaN, Infinity, -1, 101])
      expect(machineRecommendation(item({ confidence_score }))).toBeNull();
  });
});

describe('migration 99991796066282: the human scope', () => {
  const sql = readFileSync(
    join(process.cwd(), 'supabase/migrations/99991796066282_admin_review_human_scope.sql'),
    'utf8',
  )
    .replace(/^\s*--.*$/gm, '')
    .toLowerCase();
  const reason = sql.slice(
    sql.indexOf('function api_private.admin_review_human_reason'),
    sql.indexOf('function api_private.admin_review_needs_human'),
  );
  it('keeps every outing/safety class human', () => {
    for (const needle of [
      "'personality_duplicate'",
      "'namesake'",
      "'safety_notes'",
      "'accessibility'",
      "'moderation','submissions'",
      "'brand-ownership'",
      "'personality-publication'",
      "'safety' then 'safety'",
    ])
      expect(reason, needle).toContain(needle);
  });
  it('leaves researching cases to the machine', () => {
    expect(reason).toMatch(/when coalesce\(p_work_stage, ''\) = 'research' then null/);
  });
  it('is inlinable: no set clause on the per-row helpers', () => {
    expect(reason).not.toMatch(/\bset search_path\b/);
  });
  it('reads attempts from admin_review_cases through the catalog, not the research column', () => {
    expect(sql).toContain("attname = 'attempts'");
    expect(sql).toContain('coalesce(attempts, 0) >= 3');
  });
  it('filters the list and the header count with the same predicate', () => {
    expect(sql).toContain("when p_scope='human' then a.needs_human");
    expect(sql).toContain("'human_total',(select count(*) from authorized where needs_human)");
    expect(sql).toContain(
      "'human_total',count(*) filter(where api_private.admin_review_needs_human(",
    );
  });
});

describe('migration 99991796070061: geography reaches a person only on a country or identity conflict', () => {
  const sql = readFileSync(
    join(
      process.cwd(),
      'supabase/migrations/99991796070061_admin_review_human_scope_geography.sql',
    ),
    'utf8',
  )
    .replace(/^\s*--.*$/gm, '')
    .toLowerCase();
  const fn = sql.slice(sql.indexOf('create or replace function'), sql.indexOf('do $verify$'));
  it('keeps a failed country check human', () => {
    expect(fn).toMatch(/'country_match', ''\) <> 'true' then 'geography_country'/);
    expect(fn).toContain("'distance_to_city_m')::numeric > 50000 then 'geography_country'");
  });
  it('decides geography before the generic source-wide safety arm', () => {
    expect(fn.indexOf("'geography' = any")).toBeGreaterThan(-1);
    expect(fn.indexOf("'geography' = any")).toBeLessThan(
      fn.indexOf("when coalesce(p_read_risk, '') = 'safety' then 'safety'"),
    );
  });
  it('leaves the kept-human classes and escalation ahead of the geography arm', () => {
    for (const needle of [
      "then 'personality_duplicate'",
      "then 'accessibility'",
      "then 'machine_failed'",
    ])
      expect(fn.indexOf(needle), needle).toBeLessThan(fn.indexOf("'geography' = any"));
  });
  it('asserts both directions in its own postconditions', () => {
    expect(sql).toContain("raise exception 'p1 failed");
    expect(sql).toContain("raise exception 'p2 failed");
    expect(sql).toContain("raise exception 'p3 failed");
  });
  it('stays inlinable', () => {
    expect(fn).not.toMatch(/\bset search_path\b/);
  });
});
