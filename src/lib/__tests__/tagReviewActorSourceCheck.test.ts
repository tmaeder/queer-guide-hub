import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sourceCanSupport } from '@/components/admin/review-workspace/tagSourceSupport';
import { reviewContract } from '@/components/admin/review-workspace/reviewContracts';
import type { ReviewItem } from '@/hooks/useAdminReview';

/**
 * A signed-in reviewer's tag edits are attributed to them, the guard against
 * automatic edits of reviewed tags still holds, and a source finding closes
 * only on sources the server re-checks. Text checks over comment-stripped SQL,
 * so a header that quotes a phrase cannot satisfy an assertion.
 */
const MIGRATION = '99991798394379_tag_review_actor_and_source_check.sql';
const raw = readFileSync(join(process.cwd(), 'supabase', 'migrations', MIGRATION), 'utf8');
const sql = raw.replace(/--[^\n]*/g, '');

const trigger = sql.slice(
  sql.indexOf('create or replace function public.log_unified_tag_change'),
  sql.indexOf('create or replace function api_private.review_tag_sources'),
);
const rpc = sql.slice(
  sql.indexOf('create or replace function api_private.review_tag_sources'),
  sql.indexOf('revoke all on function api_private.review_tag_sources'),
);

describe('tag audit names the reviewer', () => {
  it('derives a staff actor from the signed-in account', () => {
    expect(trigger).toContain('auth.uid()');
    expect(trigger).toContain("api_private.has_any_role_jwt(array['admin','moderator','editor']");
    expect(trigger).toContain("'user:' || v_uid::text");
  });

  it('keeps sessions without a staff account automatic', () => {
    expect(trigger).toContain("coalesce(v_declared, 'system:trigger')");
    expect(trigger).toMatch(/when v_declared like 'system:%' then v_declared/);
  });

  it('still refuses automatic edits of reviewed tags', () => {
    expect(trigger).toMatch(
      /old\.human_reviewed = true\s+and v_actor like 'system:%'\s+and public\.tag_curated_change/,
    );
    expect(trigger).toContain('cannot be modified by');
  });
});

describe('source review checks the real sources', () => {
  it('requires a staff account', () => {
    expect(rpc).toMatch(/auth\.uid\(\) is null\s+or not api_private\.has_any_role_jwt/);
  });

  it('refuses sources of another tag and sources that cannot support a claim', () => {
    expect(rpc).toContain('s.tag_id = p_tag_id');
    expect(rpc).toContain("coalesce(s.source_url, '') ~ '^https?://'");
    expect(rpc).toContain("nullif(btrim(s.claim_summary), '') is not null");
  });

  it('stamps verification only after the checks', () => {
    const lastRaise = rpc.lastIndexOf('raise exception');
    expect(rpc.indexOf('set verified_at = now()')).toBeGreaterThan(lastRaise);
    expect(rpc.indexOf('source_reviewed_at = now()')).toBeGreaterThan(lastRaise);
  });

  it('is reachable only through the review inbox', () => {
    expect(sql).toMatch(
      /revoke all on function api_private\.review_tag_sources\(uuid, uuid\[\], text\) from public, anon, authenticated/,
    );
    expect(sql).toContain("elsif v_issue='high_risk_missing_source' and p_action='approve' then");
  });
});

describe('review panel', () => {
  it('lets a reviewer confirm sources for the source finding', () => {
    const item = {
      queue_type: 'tag-editorial',
      meta: { issue_code: 'high_risk_missing_source' },
    } as unknown as ReviewItem;
    const c = reviewContract(item);
    expect(c.approveDisabled).toBeFalsy();
    expect(c.approve).toBe('Confirm checked sources');
  });

  it('offers only mapped editorial receipts or valid public formal sources', () => {
    const sentence = 'A saved entry sentence.';
    const current = new Set([sentence]);
    const base = {
      source_type: 'editorial:x',
      source_url: 'https://a.example',
      claim_summary: 'c',
      claim_passages: [sentence],
    };
    expect(sourceCanSupport(base, current)).toBe(true);
    expect(sourceCanSupport(base)).toBe(false);
    expect(sourceCanSupport({ ...base, source_url: null }, current)).toBe(false);
    expect(sourceCanSupport({ ...base, claim_summary: ' ' }, current)).toBe(false);
    expect(sourceCanSupport({ ...base, claim_passages: [] }, current)).toBe(false);
    expect(sourceCanSupport({ ...base, claim_passages: ['External source excerpt.'] }, current)).toBe(false);
    expect(sourceCanSupport({ ...base, is_public: true, claim_passages: [] }, current)).toBe(false);
    expect(sourceCanSupport({ ...base, source_type: 'wikidata' }, current)).toBe(false);
    expect(sourceCanSupport({ source_type: 'statute', is_public: true })).toBe(true);
    expect(sourceCanSupport({ source_type: 'statute', is_public: true, rejected_at: '2026-12-28' })).toBe(false);
  });
});
