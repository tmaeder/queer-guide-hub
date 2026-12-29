import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));

const profileSelect = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: () => ({ select: profileSelect }) },
}));

import { fetchMemberLocations } from '../memberLocations';
import { fetchProfilesByUserIds } from '../usePageFetchers';

beforeEach(() => {
  rpc.mockReset();
});

describe('fetchMemberLocations', () => {
  it('asks in chunks of 200, the most the function reads', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    await fetchMemberLocations(Array.from({ length: 450 }, (_, i) => `u${i}`));
    expect(rpc.mock.calls.map((c) => c[1].p_user_ids.length)).toEqual([200, 200, 50]);
  });

  it('leaves locations off instead of failing the list', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'missing' } });
    expect((await fetchMemberLocations(['u1'])).size).toBe(0);
    rpc.mockRejectedValue(new Error('offline'));
    expect((await fetchMemberLocations(['u1'])).size).toBe(0);
  });

  it('makes no request for an empty list', async () => {
    await fetchMemberLocations([]);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('fetchProfilesByUserIds', () => {
  it('never reads profiles.location, and leaves a hidden location null', async () => {
    profileSelect.mockReturnValue({
      in: async () => ({ data: [{ user_id: 'u1' }, { user_id: 'u2' }], error: null }),
    });
    rpc.mockResolvedValue({ data: [{ user_id: 'u1', location: 'Berlin, Germany' }], error: null });
    expect(await fetchProfilesByUserIds(['u1', 'u2'])).toEqual([
      { user_id: 'u1', location: 'Berlin, Germany' },
      { user_id: 'u2', location: null },
    ]);
    expect(profileSelect.mock.calls[0][0]).not.toContain('location');
  });
});
