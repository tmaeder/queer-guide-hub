import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guard for the review autonomy pass (api_private.run_review_autonomy).
 * It decides review items with no human, so the safety exclusions are the
 * load-bearing part. Checks run on comment-stripped SQL of the latest
 * definition: the header quotes every exclusion, so raw-text checks are vacuous.
 */
const DIR = join(process.cwd(), 'supabase', 'migrations');
const sql = (() => {
  const hit = readdirSync(DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .filter((f) =>
      readFileSync(join(DIR, f), 'utf8').includes('function api_private.run_review_autonomy('),
    )
    .pop();
  if (!hit) throw new Error('no migration defines run_review_autonomy');
  return readFileSync(join(DIR, hit), 'utf8')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('--'))
    .join('\n');
})();
const arm = (from: string, to: string) => sql.slice(sql.indexOf(from), sql.indexOf(to));

describe('review autonomy pass', () => {
  it('dedup arm only rejects, venue pairs only, never merges', () => {
    const a = arm('from public.dedup_review_queue q', 'from public.ingestion_staging s');
    expect(a).toContain("q.entity_type='venue'");
    expect(a).toContain("set status='rejected'");
    expect(a).not.toMatch(/approved|merge_venues|_merge_core/);
  });

  it('event arm skips safety-gated and merged events', () => {
    const a = arm('from public.event_quality_issues i', 'from public.dedup_review_queue q');
    expect(a).toContain('not coalesce(e.safety_gated,false)');
    expect(a).toContain('e.duplicate_of_id is null');
    expect(a).not.toContain('description_cleanup_review');
  });

  it('staging arm excludes unproven and user sources and requires zero errors', () => {
    const a = arm(
      "s.target_table in ('venues','events','marketplace_listings')",
      "source_name='rss-news'",
    );
    expect(a).toContain("not in ('foursquare','user_submission')");
    expect(a).toContain("jsonb_array_length(s.ai_validation_result->'errors')=0");
    expect(a).toContain("? 'W_ENTITY_TYPE_UNCLEAR'");
    expect(a).toContain('s.reviewed_by is null');
  });

  it('logo arm respects human holds and in-flight repair jobs', () => {
    const a = arm("q.review_type='logo_quality'", 'from public.event_quality_issues i');
    expect(a).toContain("array['manual_hold','manual_review_required','human_reviewed']");
    expect(a).toContain("j.status='processing'");
  });

  it('never touches personality, moderation or submissions', () => {
    expect(sql).not.toMatch(/personalit|moderation_flags|community_submissions/);
  });

  it('every write is logged for reversal and the function is not client-callable', () => {
    const writes =
      sql.match(
        /^\s*update public\.(review_queue|event_quality_issues|dedup_review_queue|ingestion_staging) /gm,
      ) ?? [];
    const logs = sql.match(/insert into public\.admin_review_repairs/g) ?? [];
    expect(writes.length).toBe(6);
    expect(logs.length).toBe(writes.length);
    expect(sql).toMatch(
      /revoke all on function api_private\.run_review_autonomy\(integer,boolean\) from public, anon, authenticated/,
    );
  });
});

describe('review autonomy news-quality arm', () => {
  const news = readFileSync(join(DIR, '99991796065075_review_autonomy_news_quality.sql'), 'utf8')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('--'))
    .join('\n');

  it('skips articles a human already edited and leaves heavy cuts to a human', () => {
    expect(news).toContain('f.actor_id is not null');
    expect(news).toMatch(/length\(coalesce\(v_content,''\)\) < 0\.85\*length/);
  });

  it('rejects on the gate reasons, never on hygiene alone', () => {
    expect(news).toContain(
      "array_remove(coalesce(r.auto_publish_blocked_reasons,'{}'::text[]), 'text_hygiene')",
    );
    expect(news).toContain(
      "array['low_relevance','satire','advertorial','low_quality','empty_extraction']",
    );
  });
});
