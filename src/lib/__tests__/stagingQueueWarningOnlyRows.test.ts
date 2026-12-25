import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Warning-only staging rows must not wait for a human (2026-12-25).
 *
 * Measured: the staging inbox went 105 -> 304 in three days because
 * review_autonomy was left disabled after an auto-pause, 360.ch staged ~540
 * host venues (cinemas, parks, churches), and pipeline-deduplicate overwrote
 * existing approvals with 'auto', so the review gate re-parked them.
 * Migration 99991798214074 + three function edits.
 */

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const code = (s: string) => s.replace(/^\s*\/\/.*$/gm, '');
const sql = (s: string) => s.replace(/^\s*--.*$/gm, '');

describe('pipeline-deduplicate keeps an approval', () => {
  const src = code(read('supabase/functions/pipeline-deduplicate/index.ts'));
  it('reads review_status and preserves approved unless it is a merge candidate', () => {
    expect(src).toMatch(/dedup_details, review_status'\)/);
    expect(src).toMatch(
      /verdict\.decision === 'merge_candidate' \? 'pending_review'\s*: item\.review_status === 'approved' \? 'approved' : 'auto'/,
    );
  });
});

describe('pipeline-review-gate approves exact refreshes of live listings', () => {
  const src = code(read('supabase/functions/pipeline-review-gate/index.ts'));
  it('selects score >= 0.99 duplicates whose match is active', () => {
    expect(src).toContain(".eq('dedup_status', 'duplicate')");
    expect(src).toContain(".gte('dedup_match_score', 0.99)");
    expect(src).toContain(".eq('status', 'active')");
  });
  it('approves them before the confidence routing', () => {
    const refresh = src.indexOf('if (exactRefresh.has(item.id) && !forceReview)');
    const scoreGate = src.indexOf('if (combinedScore >= autoApproveAbove');
    expect(refresh).toBeGreaterThan(0);
    expect(refresh).toBeLessThan(scoreGate);
  });
});

describe('agenda venues carry contacts{}', () => {
  it('normalizeAgendaVenue fills contacts from phone/website', () => {
    const src = code(read('supabase/functions/_shared/agenda-feeds.ts'));
    expect(src).toMatch(/contacts: v\.phone \|\| v\.website \?/);
  });
});

describe('migration 99991798214074', () => {
  const m = sql(read('supabase/migrations/99991798214074_staging_queue_warning_only_rows.sql'));
  it('keeps event-source host venues out of the autonomy approval', () => {
    expect(m).toContain(`and not (s.target_table='venues' and (coalesce(s.source_type,'') like 'agenda-%' or s.source_type='eventfrog'))`);
    expect(m).toMatch(/raise exception 'run_review_autonomy: source exclusion line not found exactly once'/);
  });
  it('stops 360-ch staging venues and rejects its pending venue rows', () => {
    expect(m).toMatch(/set config = config \|\| '\{"stage_venues": false\}'::jsonb[\s\S]*where slug = '360-ch'/);
    expect(m).toMatch(/where source_type = 'agenda-360-ch' and target_table = 'venues' and disposition = 'pending';/);
  });
  it('re-enables review_autonomy AND schedules its cron (rpc rows are not reconciled)', () => {
    expect(m).toMatch(/set enabled = true, consecutive_failures = 0\s+where slug = 'review_autonomy'/);
    expect(m).toContain("select cron.schedule('review_autonomy'");
  });
  it('restores only uncontradicted approvals', () => {
    expect(m).toContain("s.review_notes is null or s.review_notes like 'auto-autonomy:v1 approved%'");
    expect(m).toContain("s.dedup_status is distinct from 'merge_candidate'");
    expect(m).toContain("and not (s.target_table = 'venues' and (coalesce(s.source_type,'') like 'agenda-%' or s.source_type = 'eventfrog'))");
  });
  it('every postcondition raises', () => {
    for (const p of ['P1', 'P2', 'P3', 'P4', 'P5']) expect(m).toMatch(new RegExp(`raise exception '${p} failed`));
  });
});
