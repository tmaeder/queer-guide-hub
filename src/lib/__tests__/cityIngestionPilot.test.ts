import { describe, expect, it } from 'vitest';
import {
  CITY_STAGES,
  runCityStages,
} from '../../../supabase/functions/city-ingestion-pilot/runner';

describe('city ingestion queue pilot', () => {
  it('orders canonical gates before commit and scopes every HTTP stage to cities', async () => {
    const called: string[] = [];
    const result = await runCityStages(async (stage) => {
      called.push(stage.name);
      if (stage.endpoint)
        expect(stage.body).toMatchObject({
          targetTable: 'cities',
          batch_size: stage.name === 'dedup' ? 8 : 20,
        });
      expect(stage.body).not.toHaveProperty('pipeline_run_id');
      return { success: true, items_processed: 2, items_succeeded: 1 };
    });
    expect(called).toEqual(['normalize', 'validate', 'dedup', 'review', 'commit']);
    expect(result).toMatchObject({ error: null, more: false, examined: 10, changed: 5 });
  });
  it('does not commit after a semantic gate failure returned with HTTP 200', async () => {
    const called: string[] = [];
    const result = await runCityStages(async (stage) => {
      called.push(stage.name);
      return { success: true, items_failed: stage.name === 'dedup' ? 1 : 0 };
    });
    expect(called).toEqual(['normalize', 'validate', 'dedup']);
    expect(result.error).toContain('dedup');
  });
  it('preserves completed stage evidence when the next stage throws', async () => {
    const result = await runCityStages(async (stage) => {
      if (stage.name === 'validate') throw new Error('upstream timeout');
      return { items_processed: 3 };
    });
    expect(result.stages.normalize).toEqual({ items_processed: 3 });
    expect(result.stages.validate.error).toBe('upstream timeout');
    expect(result.stages).not.toHaveProperty('commit');
  });
  it('yields with durable pending work before the invocation budget is exhausted', async () => {
    let clock = 0;
    const called: string[] = [];
    const result = await runCityStages(
      async (stage, timeout) => {
        called.push(stage.name);
        expect(timeout).toBeLessThanOrEqual(30_000);
        clock += 42_000;
        return { success: true };
      },
      () => clock,
    );
    expect(called).toEqual(['normalize']);
    expect(result).toMatchObject({ more: true, error: null });
    expect(CITY_STAGES).toHaveLength(5);
  });
});
