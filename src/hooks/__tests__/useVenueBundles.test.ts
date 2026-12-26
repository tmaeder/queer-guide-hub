import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc, untypedSupabase: {} }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }));
import { linkVenueBundle, undoVenueBundle } from '../useVenueBundles';

const members = ['a', 'b', 'c'].map((event_id) => ({ event_id, updated_at: `t-${event_id}` }));
const args = {
  batchId: 'batch',
  bundle: { name_key: 'eaglenyc', city_id: 'nyc' },
  venueId: 'venue',
  members,
};
const answer = (linked: string[], remaining: typeof members, failed: unknown[] = []) => ({
  data: { ok: true, linked, remaining, failed },
  error: null,
});

beforeEach(() => rpc.mockReset());

describe('linkVenueBundle', () => {
  it('continues the same batch until nothing remains', async () => {
    rpc
      .mockResolvedValueOnce(answer(['a'], members.slice(1)))
      .mockResolvedValueOnce(answer(['b'], [], [{ event_id: 'c', error: 'Event changed' }]));
    const result = await linkVenueBundle(args);
    expect(result).toEqual({
      batchId: 'batch',
      linked: 2,
      failed: [{ event_id: 'c', error: 'Event changed' }],
    });
    expect(rpc.mock.calls.map(([, params]) => params.p_batch_id)).toEqual(['batch', 'batch']);
    expect(rpc.mock.calls[1][1].p_events).toEqual(members.slice(1));
  });

  it('throws when nothing was confirmed', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'timeout' } });
    await expect(linkVenueBundle(args)).rejects.toThrow('timeout');
  });

  it('reports only confirmed links when a later request fails, so they can be undone', async () => {
    rpc
      .mockResolvedValueOnce(answer(['a'], members.slice(1)))
      .mockResolvedValueOnce({ data: null, error: { message: 'timeout' } });
    expect(await linkVenueBundle(args)).toMatchObject({ linked: 1, interrupted: 'timeout' });
  });

  it('stops instead of looping when the server makes no progress', async () => {
    rpc.mockResolvedValue(answer([], members));
    expect(await linkVenueBundle(args)).toMatchObject({ linked: 0 });
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

it('undoes in steps and adds up the result', async () => {
  rpc
    .mockResolvedValueOnce({
      data: { ok: true, undone: 14, skipped: [], remaining: 3 },
      error: null,
    })
    .mockResolvedValueOnce({
      data: { ok: true, undone: 3, skipped: [], remaining: 0 },
      error: null,
    });
  expect(await undoVenueBundle('batch')).toEqual({ undone: 17, skipped: [] });
});
