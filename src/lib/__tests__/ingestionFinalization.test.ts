import { describe, expect, it, vi } from 'vitest';
import { finalizeQueueWithRetry } from '../../../supabase/functions/ingestion-domain-worker/finalization';
import { runDomainStages } from '../../../supabase/functions/ingestion-domain-worker/runner';

function clock() {
  let time = 0;
  return {
    now: () => time,
    sleep: vi.fn(async (ms: number) => {
      time += ms;
    }),
    random: () => 0.5,
    advance: (ms: number) => {
      time += ms;
    },
  };
}
describe('receipt-backed queue finalization', () => {
  it('returns immediately when acknowledged', async () => {
    const timing = clock();
    const call = vi.fn(async () => ({ data: { finished: 2 }, error: null }));
    expect(await finalizeQueueWithRetry(call, timing)).toEqual({
      data: { finished: 2 },
      attempts: 1,
      recovered: false,
    });
    expect(timing.sleep).not.toHaveBeenCalled();
  });
  it('recovers from two schema-cache errors without repeating stages', async () => {
    const commit = vi.fn(async () => ({ items_succeeded: 2 }));
    await runDomainStages([{ name: 'commit' }], 0, commit);
    let attempts = 0;
    const call = vi.fn(async (signal: AbortSignal) => {
      expect(signal).toBeInstanceOf(AbortSignal);
      return ++attempts <= 2
        ? {
            data: null,
            error: {
              code: 'PGRST002',
              message: 'Could not query the database for the schema cache. Retrying.',
            },
          }
        : { data: { finished: 2 }, error: null };
    });
    const timing = clock();
    expect(await finalizeQueueWithRetry(call, timing)).toMatchObject({
      attempts: 3,
      recovered: true,
    });
    expect(timing.sleep.mock.calls).toEqual([[500], [1000]]);
    expect(commit).toHaveBeenCalledTimes(1);
  });
  it('recovers a lost HTTP response after the database already acknowledged', async () => {
    let writes = 0;
    let receipt = false;
    const call = vi.fn(async () => {
      if (!receipt) {
        receipt = true;
        writes++;
        throw new TypeError('fetch failed');
      }
      return { data: { replayed: true, finished: 2 }, error: null };
    });
    expect(await finalizeQueueWithRetry(call, clock())).toMatchObject({
      attempts: 2,
      data: { replayed: true },
    });
    expect(writes).toBe(1);
  });
  it.each(['40001', '22023', '42501', '23514'])(
    'does not retry deterministic error %s',
    async (code) => {
      const timing = clock();
      const call = vi.fn(async () => ({ data: null, error: { code, message: 'permanent error' } }));
      await expect(finalizeQueueWithRetry(call, timing)).rejects.toMatchObject({
        attempts: 1,
        failure: { code },
      });
      expect(call).toHaveBeenCalledTimes(1);
      expect(timing.sleep).not.toHaveBeenCalled();
    },
  );
  it('bounds a persistent outage to five attempts', async () => {
    const call = vi.fn(async () => ({
      data: null,
      error: { code: 'PGRST002', message: 'schema unavailable' },
    }));
    await expect(finalizeQueueWithRetry(call, clock())).rejects.toMatchObject({ attempts: 5 });
    expect(call).toHaveBeenCalledTimes(5);
  });
  it('respects the total deadline even when attempts consume time', async () => {
    const timing = clock();
    const call = vi.fn(async () => {
      timing.advance(24_900);
      return { data: null, error: { code: 'PGRST002', message: 'schema unavailable' } };
    });
    await expect(finalizeQueueWithRetry(call, timing)).rejects.toMatchObject({ attempts: 1 });
    expect(call).toHaveBeenCalledTimes(1);
    expect(timing.now()).toBe(25_000);
  });
  it('rejects a missing acknowledgment instead of assuming success', async () => {
    await expect(
      finalizeQueueWithRetry(async () => ({ data: null, error: null }), clock()),
    ).rejects.toMatchObject({ attempts: 1, failure: { code: 'missing_ack' } });
  });
});
