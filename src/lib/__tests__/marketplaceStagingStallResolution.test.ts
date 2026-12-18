import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261218164830 + 20261218165204 + the two batch-size follow-ups:
 * approved marketplace staging rows that could never pass the commit gate
 * are resolved without a person. Group D (legacy rows the classifier answered
 * not relevant) is deliberately never decided here. Comment lines are
 * stripped so the headers cannot satisfy an assertion.
 */
const root = join(__dirname, '../../..');
const code = (s: string) =>
  s
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');
const read = (f: string) => code(readFileSync(join(root, 'supabase/migrations', f), 'utf8'));
const first = read('20261218164830_marketplace_staging_stall_resolution.sql');
const defer = read('20261218165204_ingestion_defer_dispatch_for_bulk_writers.sql');
const batches = [
  read('20261218170943_marketplace_staging_stall_resolution_batch.sql'),
  read('20261218171921_marketplace_staging_stall_resolution_batch_40.sql'),
  read('20261218192653_marketplace_staging_stall_resolution_batch_30.sql'),
];

const fnBody = (sql: string, name: string) => {
  const start = sql.indexOf(`create or replace function api_private.${name}(`);
  return start < 0 ? '' : sql.slice(start, sql.indexOf('$fn$;', start));
};
const group = fnBody(first, 'marketplace_stall_group');
const resolver = fnBody(defer, 'resolve_marketplace_staging_stalls');

describe('marketplace staging stall groups', () => {
  it('only considers approved, pending marketplace rows and skips staff decisions', () => {
    expect(group).toContain("s.target_table is distinct from 'marketplace_listings'");
    expect(group).toContain("s.review_status not in ('auto','approved') then null");
    expect(group).toMatch(/d\.actor_kind = 'staff'\) then null/);
  });

  it('inherits only from an active listing of the same product that passed relevance', () => {
    expect(group).toContain(
      "when s.classification_result is null and s.dedup_status = 'duplicate' and s.error_message is null then",
    );
    expect(group).toContain(
      "case when l.status = 'active' and l.lgbti_relevance_score >= 0.5 then 'inherit' else 'retire' end",
    );
    expect(group).toContain(
      'l.id = s.dedup_match_id and l.source_type = s.source_type and l.source_entity_id = s.source_entity_id',
    );
  });

  it('marks a legacy row relevant only on its own relevant answer, never on its score', () => {
    const arm = group.slice(
      group.indexOf("s.error_message = 'relevance_needs_review'"),
      group.indexOf("'legacy_true'"),
    );
    expect(arm).toContain("s.classification_result->>'observed_relevance_answer' = 'true'");
    expect(arm).toContain("(s.classification_result->>'answer_confidence')::numeric >= 0.6");
    expect(arm).not.toContain('lgbti_relevance_score');
  });

  it('verifies group D is never classified, with a positive control', () => {
    const verify = first.slice(first.indexOf('do $verify$'));
    expect(verify).toMatch(
      /'observed_relevance_answer', 'false'[\s\S]*'lgbti_relevance_score', 1\)/,
    );
    expect(verify).toMatch(/d_row\)\) is not null then\s+raise exception/);
    expect(verify).toMatch(/c_row\)\) is distinct from 'legacy_true' then\s+raise exception/);
  });
});

describe('resolver', () => {
  it('commits exactly the rows it made eligible, through the cohort hook', () => {
    expect(resolver).toContain(
      "select array_agg(id) into v_commit from _mss where grp in ('inherit','legacy_true')",
    );
    expect(resolver).toContain(
      "perform set_config('app.ingestion_staging_ids', v_commit::text, true)",
    );
    expect(resolver).toContain(
      'public.commit_marketplace_staging_batch(cardinality(v_commit), null)',
    );
    expect(resolver).toContain("perform set_config('app.ingestion_staging_ids', '', true)");
  });

  it('closes retire and negative rows as rejected and nothing else', () => {
    expect(resolver).toMatch(/disposition = 'rejected',[\s\S]*?m\.grp in \('retire','negative'\)/);
    expect(resolver.match(/disposition = 'rejected'/g)).toHaveLength(1);
  });

  it('records every change with its prior values', () => {
    expect(resolver).toContain("'marketplace_staging_stall:v1:' || m.grp");
    expect(resolver).toContain("'before', m.before");
  });

  it('writes nothing in a dry run', () => {
    const dry = resolver.indexOf("return jsonb_build_object('dry_run', true");
    expect(dry).toBeGreaterThan(0);
    expect(resolver.indexOf('update public.ingestion_staging')).toBeGreaterThan(dry);
  });

  it('defers the wake-up for its own writes and dispatches once at the end', () => {
    const on = resolver.indexOf("set_config('app.ingestion_defer_dispatch', 'on', true)");
    const off = resolver.indexOf("set_config('app.ingestion_defer_dispatch', '', true)");
    const firstWrite = resolver.indexOf('update public.ingestion_staging');
    expect(on).toBeGreaterThan(0);
    expect(on).toBeLessThan(firstWrite);
    expect(off).toBeGreaterThan(resolver.indexOf('commit_marketplace_staging_batch'));
    expect(resolver.indexOf('perform public.dispatch_ingestion_domain_queue()')).toBeGreaterThan(
      off,
    );
  });
});

describe('enqueue_ingestion_domain defer switch', () => {
  const patch = defer.slice(defer.indexOf('do $patch$'), defer.indexOf('end $patch$'));
  it('patches the live body exactly once, never restated', () => {
    expect(patch).toContain(
      "pg_get_functiondef('api_private.enqueue_ingestion_domain()'::regprocedure)",
    );
    expect(patch).toMatch(/<> 1 then\s+raise exception/);
    expect(defer).not.toMatch(/create or replace function api_private\.enqueue_ingestion_domain/i);
  });
  it('skips only the wake-up call, not the queue insert', () => {
    const replacement = patch.slice(patch.indexOf('v_new constant text'), patch.indexOf('begin\n'));
    expect(replacement).toContain("current_setting(''app.ingestion_defer_dispatch'', true)");
    expect(replacement).not.toContain('INSERT');
    const verify = defer.slice(defer.indexOf('do $verify$'));
    expect(verify).toMatch(
      /position\('INSERT INTO api_private\.ingestion_domain_queue' in v_def\) > position\('app\.ingestion_defer_dispatch' in v_def\) then\s+raise exception/,
    );
  });
});

describe.each(batches.map((b, i) => [i, b] as const))('batch follow-up %i', (_, sql) => {
  it('keeps registry and cron in step and inside the 110s budget', () => {
    const n = sql.match(/resolve_marketplace_staging_stalls\((\d+),false\)/)?.[1];
    expect(Number(n)).toBeLessThanOrEqual(60);
    expect(sql.match(/resolve_marketplace_staging_stalls\(\d+,false\)/g)?.length).toBe(3);
    expect(sql).toMatch(/j\.schedule = a\.schedule[\s\S]*then\s+raise exception/);
  });
});
