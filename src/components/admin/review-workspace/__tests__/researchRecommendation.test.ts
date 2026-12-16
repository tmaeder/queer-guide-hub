import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ReviewItem, ResearchRecommendation } from '@/hooks/useAdminReview';
import { canApplySuggestionToGroup, machineRecommendation } from '../reviewContracts';

const rec = (recommendation: 'approve' | 'reject' = 'approve'): ResearchRecommendation => ({
  recommendation,
  reason: 'Source confirms it.',
  evidence: [{ url: 'https://example.org', quote: 'q' }],
  payload: {},
});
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

describe('machineRecommendation prefers research', () => {
  it('uses the researched recommendation over confidence', () => {
    expect(
      machineRecommendation(
        item({ confidence_score: 0.9, research_recommendation: rec('reject') }),
      ),
    ).toBe('reject');
    expect(
      machineRecommendation(item({ confidence_score: 0.6, research_recommendation: rec() })),
    ).toBe('approve');
  });
  it('does not infer an action from detector confidence without research', () => {
    expect(machineRecommendation(item({ research_recommendation: null }))).toBeNull();
  });
});

describe('group suggestion is never offered for outing or safety groups', () => {
  const two = (over: Partial<ReviewItem>) => [
    item({ research_recommendation: rec(), ...over }),
    item({ id: '2', research_recommendation: rec('reject'), ...over }),
  ];
  it('offers it when every row is researched', () => {
    expect(canApplySuggestionToGroup(two({ human_reason: 'conflict' }))).toBe(true);
  });
  it.each(['personality_publication', 'namesake', 'personality_duplicate', 'safety'] as const)(
    'refuses %s',
    (reason) => {
      expect(canApplySuggestionToGroup(two({ human_reason: reason }))).toBe(false);
    },
  );
  it('refuses a safety-risk row, a single row, or an unresearched row', () => {
    expect(canApplySuggestionToGroup(two({ risk: 'safety' }))).toBe(false);
    expect(canApplySuggestionToGroup([item({ research_recommendation: rec() })])).toBe(false);
    expect(canApplySuggestionToGroup([item({ research_recommendation: rec() }), item()])).toBe(
      false,
    );
  });
});

describe('admin_review_recommendations migration', () => {
  const sql = readFileSync(
    join(process.cwd(), 'supabase/migrations/99991796196049_admin_review_recommendations.sql'),
    'utf8',
  ).replace(/^\s*--.*$/gm, '');
  it('is staff-read only and service_role written', () => {
    expect(sql).toMatch(/enable row level security/);
    expect(sql).toMatch(
      /revoke all on public\.admin_review_recommendations from public, anon, authenticated/,
    );
    expect(sql).toMatch(
      /for select to authenticated\s+using \(public\.has_any_role_jwt\(array\['admin', 'moderator'\]/,
    );
    expect(sql).not.toMatch(/grant (insert|update|delete|all)[^;]*to authenticated/);
  });
  it('anchor-patches the worklist and aborts unless the anchor occurs once', () => {
    expect(sql).toMatch(/pg_get_functiondef\(v_sig\)/);
    expect(sql).toMatch(/if v_count <> 1 then\s+raise exception/);
    expect(sql).toMatch(/'research_recommendation',\(SELECT jsonb_build_object/);
    expect(sql).not.toMatch(/create or replace function api_private\.get_admin_review_worklist/i);
  });
});
