import { describe, expect, it } from 'vitest';
import { parseIngestionCohort } from '../../../supabase/functions/_shared/ingestion-cohort';
import { runDomainStages } from '../../../supabase/functions/ingestion-domain-worker/runner';
const a = '11111111-1111-4111-8111-111111111111';
const stages = [{ name: 'validate' }, { name: 'dedup' }, { name: 'review' }, { name: 'commit' }];
describe('bounded ingestion cohorts', () => {
  it('preserves unscoped callers and deduplicates explicit scopes', () => {
    expect(parseIngestionCohort({})).toBeNull();
    expect(parseIngestionCohort({ targetTable: 'events', staging_ids: [a, a] })).toEqual({
      targetTable: 'events',
      ids: [a],
    });
  });
  it.each([{ ids: [] }, { ids: ['bad'] }, { ids: Array(11).fill(a) }])(
    'rejects invalid scopes without widening the batch: %j',
    ({ ids }) => {
      expect(() => parseIngestionCohort({ targetTable: 'events', staging_ids: ids })).toThrow(
        'invalid_ingestion_cohort',
      );
    },
  );
  it('rejects unknown target tables', () => {
    expect(() => parseIngestionCohort({ targetTable: 'users', staging_ids: [a] })).toThrow();
  });
  it('resumes from the persisted stage instead of repeating expensive upstream work', async () => {
    const called: string[] = [];
    const result = await runDomainStages(stages, 2, async (stage) => {
      called.push(stage.name);
      return { items_processed: 2, items_succeeded: 2 };
    });
    expect(called).toEqual(['review', 'commit']);
    expect(result).toMatchObject({
      nextStage: 0,
      more: false,
      error: null,
      examined: 4,
      changed: 4,
    });
  });
  it('retains the next stage when the time budget expires', async () => {
    let clock = 0;
    const result = await runDomainStages(
      stages,
      0,
      async () => {
        clock += 42_000;
        return { success: true };
      },
      () => clock,
    );
    expect(result).toMatchObject({ nextStage: 1, more: true, error: null });
  });
  it('does not cross a failed semantic gate', async () => {
    const called: string[] = [];
    const result = await runDomainStages(stages, 0, async (stage) => {
      called.push(stage.name);
      return { items_failed: 1 };
    });
    expect(called).toEqual(['validate']);
    expect(result.nextStage).toBe(0);
    expect(result.error).toContain('validate');
  });
  it.each([
    { circuit_tripped: 1 },
    { message: 'daily_cap_reached' },
    { evidence_deferred: 1 },
    { worker_deferred: 1 },
  ])('defers provider/budget holds instead of committing: %j', async (response) => {
    const called: string[] = [];
    const result = await runDomainStages(stages, 1, async (stage) => {
      called.push(stage.name);
      return response;
    });
    expect(called).toEqual(['dedup']);
    expect(result).toMatchObject({ nextStage: 1, more: true, deferred: true, error: null });
  });
  it('does not mistake policy rejection counters for infrastructure failure', async () => {
    const result = await runDomainStages(stages, 0, async () => ({
      success: true,
      rejected: 2,
      items_failed: 0,
    }));
    expect(result.error).toBeNull();
  });
  it('rejects a corrupt cursor', async () => {
    await expect(runDomainStages(stages, -1, async () => ({}))).rejects.toThrow(
      'invalid_stage_cursor',
    );
  });
});
