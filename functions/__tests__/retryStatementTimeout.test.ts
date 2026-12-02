import { describe, expect, it, vi } from 'vitest';
import { retryStatementTimeout } from '../../supabase/functions/_shared/retry-statement-timeout';

describe('account-erasure statement timeout retry', () => {
  it('retries one rolled-back transaction and returns the successful result', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: { code: '57014' } })
      .mockResolvedValueOnce({ data: { deleted: true }, error: null });
    expect(await retryStatementTimeout(execute)).toEqual({ data: { deleted: true }, error: null });
    expect(execute).toHaveBeenCalledTimes(2);
  });
  it('does not repeat authorization or other database failures', async () => {
    const failure = { data: null, error: { code: '42501' } };
    const execute = vi.fn().mockResolvedValue(failure);
    expect(await retryStatementTimeout(execute)).toBe(failure);
    expect(execute).toHaveBeenCalledOnce();
  });
  it('stops after a second timeout and preserves the error', async () => {
    const failure = { data: null, error: { code: '57014' } };
    const execute = vi.fn().mockResolvedValue(failure);
    expect(await retryStatementTimeout(execute)).toBe(failure);
    expect(execute).toHaveBeenCalledTimes(2);
  });
});
