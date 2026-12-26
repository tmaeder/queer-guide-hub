import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));
import { saveReviewOutcome, undoReviewOutcome } from '../useReviewOutcome';

const targets = ['a', 'b', 'c'].map((id) => ({ id, updated_at: 't' }));
const save = () => saveReviewOutcome({ outcome: 'no_fixed_venue', kind: 'changes', targets });
const reply = (saved: string[], remaining: unknown[] = [], failed: unknown[] = []) => ({
  data: { ok: true, saved, failed, remaining },
  error: null,
});
beforeEach(() => rpc.mockReset());

describe('saveReviewOutcome', () => {
  it('continues the same batch until nothing is left', async () => {
    rpc
      .mockResolvedValueOnce(reply(['a'], targets.slice(1)))
      .mockResolvedValueOnce(reply(['b'], [], [{ id: 'c', error: 'changed' }]));
    const result = await save();
    expect(result).toMatchObject({ saved: 2, failed: [{ id: 'c', error: 'changed' }] });
    expect(rpc.mock.calls[1][1].p_batch_id).toBe(rpc.mock.calls[0][1].p_batch_id);
    expect(rpc.mock.calls[1][1].p_targets).toEqual(targets.slice(1));
  });
  it('fails when nothing was saved, and reports what was saved otherwise', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    await expect(save()).rejects.toThrow('down');
    rpc
      .mockResolvedValueOnce(reply(['a'], targets.slice(1)))
      .mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    expect(await save()).toMatchObject({ saved: 1, interrupted: 'down' });
  });
  it('stops when the server makes no progress', async () => {
    rpc.mockResolvedValue(reply([], targets));
    await expect(save()).rejects.toThrow('not confirmed');
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

it('undo adds up all requests', async () => {
  const skipped = [{ id: 'b', error: 'changed' }];
  rpc
    .mockResolvedValueOnce({ data: { ok: true, undone: 1, skipped, remaining: 1 }, error: null })
    .mockResolvedValueOnce({
      data: { ok: true, undone: 1, skipped: [], remaining: 0 },
      error: null,
    });
  expect(await undoReviewOutcome('x')).toEqual({ undone: 2, skipped });
});
