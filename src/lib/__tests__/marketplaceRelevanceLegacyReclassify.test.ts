import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 99991797616562: parked legacy relevance rows are re-run through Jev
 * only, for sources whose public text may be sent to it. Comment lines are
 * stripped so the header cannot satisfy an assertion.
 */
const root = join(__dirname, '../../..');
const code = (s: string) =>
  s
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');
const sql = code(
  readFileSync(
    join(root, 'supabase/migrations/99991797616562_marketplace_relevance_legacy_reclassify.sql'),
    'utf8',
  ),
);
const ts = readFileSync(join(root, 'supabase/functions/_shared/jev-pipeline-judgments.ts'), 'utf8');
const fn = (name: string) => {
  const start = sql.indexOf(`create or replace function ${name}(`);
  return start < 0 ? '' : sql.slice(start, sql.indexOf('$fn$;', start));
};
const record = fn('public.record_marketplace_relevance_reclassify');
const candidates = fn('public.marketplace_relevance_reclassify_candidates');
const driver = fn('api_private.enqueue_marketplace_reclassify');
const group = fn('api_private.marketplace_stall_group');
const resolver = fn('api_private.resolve_marketplace_staging_stalls');

const parked = [
  "s.error_message = 'relevance_needs_review'",
  "s.classification_result->>'classifier' = 'legacy_cf_validated_v2'",
  "s.classification_result->>'observed_relevance_answer' is distinct from 'true'",
  "not (s.classification_result ? 'reclassify_skipped')",
  "d.actor_kind = 'staff')",
];

describe('legacy relevance re-run', () => {
  it('registry source list equals the sources Jev may see', () => {
    const tsList = [
      ...code(
        ts
          .match(/PUBLIC_MARKETPLACE_SOURCES = \[([\s\S]*?)\] as const/)![1]
          .replace(/\/\/.*$/gm, ''),
      ).matchAll(/'([^']+)'/g),
    ].map((m) => m[1]);
    const regList = JSON.parse(sql.match(/"source_names":(\[[^\]]*\])/)![1]);
    expect(tsList.length).toBeGreaterThan(10);
    expect(regList).toEqual(tsList);
  });

  it('only ever touches parked legacy rows, in all three places', () => {
    for (const body of [record, candidates, driver]) {
      for (const p of parked) expect(body).toContain(p);
    }
    expect(record).toContain('s.updated_at = p_expected_updated_at');
    expect(candidates).toContain('s.source_name = any(p_source_names)');
    expect(driver).toContain('s.source_name = any(v_sources)');
  });

  it('accepts only Jev verdicts whose direction matches the decision', () => {
    expect(record).toContain(
      "p_classification->>'classifier' is distinct from 'jev-product-relevance-v1'",
    );
    expect(record).toMatch(
      /p_decision = 'approve' and p_classification->'lgbti_relevant' <> 'true'::jsonb/,
    );
    expect(record).toMatch(
      /p_decision = 'reject' and p_classification->'lgbti_relevant' <> 'false'::jsonb/,
    );
  });

  it('keeps the legacy verdict and maps each decision', () => {
    expect(record).toContain(
      "jsonb_build_object('previous_classification', s.classification_result)",
    );
    expect(record).toContain(
      "disposition = case when p_decision = 'reject' then 'rejected' else s.disposition end",
    );
    expect(record).toContain(
      "error_message = case p_decision when 'reject' then 'relevance_negative' when 'approve' then null else s.error_message end",
    );
  });

  it('stall job commits re-run approvals only', () => {
    expect(group).toMatch(
      /'jev-product-relevance-v1'[\s\S]*'lgbti_relevant' = 'true'::jsonb[\s\S]*\? 'previous_classification' then 'reclassified'/,
    );
    expect(resolver).toContain("where grp in ('inherit','legacy_true','reclassified')");
    expect(resolver.match(/'reclassified'/g)).toHaveLength(2);
  });

  it('driver selects ids itself and posts them under a key the cohort parser ignores', () => {
    expect(driver).toContain("'reclassify_ids', to_jsonb(v_ids)");
    expect(driver).not.toContain("'staging_ids'");
    expect(driver).toMatch(
      /status in \('queued','running'\)\) then\s+return jsonb_build_object\('skipped','job_open'\)/,
    );
  });

  it('reaches the RPCs only as the service role', () => {
    expect(sql).toMatch(
      /revoke all on function public\.marketplace_relevance_reclassify_candidates/,
    );
    expect(sql).toMatch(
      /grant execute on function public\.marketplace_relevance_reclassify_candidates\(uuid\[\], text\[\]\),\s+public\.record_marketplace_relevance_reclassify\(uuid, timestamptz, jsonb, text\) to service_role/,
    );
  });
});
