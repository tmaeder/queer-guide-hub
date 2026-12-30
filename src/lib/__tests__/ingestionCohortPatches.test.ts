import { describe, expect, it } from 'vitest';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { addIngestionCohort } from '../../../scripts/lib/ingestion-cohort-patches.mjs';
import { parseIngestionCohort } from '../../../supabase/functions/_shared/ingestion-cohort';
const id = '11111111-1111-4111-8111-111111111111';
function compile(source: string, slug: string) {
  const patched = addIngestionCohort(source, slug).replace(/^import .*ingestion-cohort.ts'\n/, '');
  const compiled = ts.transpileModule(patched, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return runInNewContext(compiled + '\nselect;', {
    parseIngestionCohort,
    errorResponse: (error: string, status: number) => ({ error, status }),
  }) as (req: { json: () => Promise<unknown> }, db: unknown) => Promise<unknown>;
}
const direct = `async function select(req, supabase) {
    const body = await req.json().catch(() => ({}))
    let query = supabase.from('ingestion_staging')
    const { data: items, error } = await query
    return items
}`;
describe('live-bundle cohort patch compatibility', () => {
  it('leaves ordinary requests unscoped and narrows an explicit cohort before selection', async () => {
    const filters: unknown[] = [];
    const query = {
      in: (...args: unknown[]) => {
        filters.push(args);
        return query;
      },
      eq: (...args: unknown[]) => {
        filters.push(args);
        return query;
      },
      then: (resolve: (value: unknown) => void) => resolve({ data: [], error: null }),
    };
    const select = compile(direct, 'pipeline-validate');
    await select({ json: async () => ({}) }, { from: () => query });
    expect(filters).toEqual([]);
    await select(
      { json: async () => ({ targetTable: 'events', staging_ids: [id] }) },
      { from: () => query },
    );
    expect(filters).toEqual([
      ['id', [id]],
      ['target_table', 'events'],
      ['disposition', ['pending', 'approved']],
    ]);
  });
  it('rejects an empty cohort before a database query can start', async () => {
    let calls = 0;
    const select = compile(direct, 'pipeline-normalize');
    const result = await select(
      { json: async () => ({ targetTable: 'events', staging_ids: [] }) },
      {
        from: () => {
          calls++;
        },
      },
    );
    expect(result).toEqual({ error: 'invalid_ingestion_cohort', status: 400 });
    expect(calls).toBe(0);
  });
  it('scopes both review reconciliation and the candidate RPC', async () => {
    const source = `async function select(req, supabase) {
    const body = await req.json().catch(() => ({}))
    const dryRun = false, shadowOnly = false
    let staleReviewsReconciled = 0
    if (!dryRun && !shadowOnly) {
      await supabase.rpc('reconcile_staging_gate_reviews', {p_staging_id:null})
    }
    // Filter actionable verdicts before limiting.
    const {data} = await supabase.rpc('pipeline_review_gate_candidates', {p_batch_size:2})
    return data
}`;
    const calls: Array<[string, Record<string, unknown>]> = [];
    await compile(source, 'pipeline-review-gate')(
      { json: async () => ({ targetTable: 'events', staging_ids: [id] }) },
      {
        rpc: async (name: string, args: Record<string, unknown>) => {
          calls.push([name, args]);
          return { data: [], error: null };
        },
      },
    );
    expect(calls[0]).toEqual([
      'reconcile_staging_gate_reviews',
      { p_staging_id: id, p_batch: 1, p_dry_run: false },
    ]);
    expect(calls[1]).toEqual([
      'pipeline_review_gate_candidates_cohort',
      { p_target_table: 'events', p_staging_ids: [id], p_batch_size: 2 },
    ]);
  });
  it('preserves the stricter marketplace request parser and existing candidate options', async () => {
    const source = `async function select(req, supabase) {
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return errorResponse('Invalid relevance request', 400, req)
    const {data} = await supabase.rpc('marketplace_relevance_candidates', {p_limit:2,p_jev_only:true})
    return data
}`;
    const calls: unknown[] = [];
    const select = compile(source, 'marketplace-relevance');
    const db = {
      rpc: async (...args: unknown[]) => {
        calls.push(args);
        return { data: [] };
      },
    };
    expect(await select({ json: async () => null }, db)).toEqual({
      error: 'Invalid relevance request',
      status: 400,
    });
    expect(calls).toHaveLength(0);
    await select(
      { json: async () => ({ targetTable: 'marketplace_listings', staging_ids: [id] }) },
      db,
    );
    expect(calls[0]).toEqual([
      'marketplace_relevance_candidates_cohort',
      { p_staging_ids: [id], p_limit: 2, p_jev_only: true },
    ]);
  });
});
