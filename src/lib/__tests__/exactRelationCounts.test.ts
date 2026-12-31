import { describe, expect, it, vi } from 'vitest';
import {
  loadExactRelationCounts,
  requireExactCount,
  withOptionalVenueOrganizationCount,
} from '../exactRelationCounts';

describe('exact relation counts', () => {
  it('retains large actual exact counts and zero without downloading rows', async () => {
    const load = vi.fn(async (id: string) => ({ count: id === 'a' ? 1242 : 0, error: null }));
    const result = await loadExactRelationCounts(['a', 'b', 'a'], load, () => true);
    expect(result).toEqual(
      new Map([
        ['a', [{ count: 1242 }]],
        ['b', [{ count: 0 }]],
      ]),
    );
    expect(load.mock.calls).toEqual([['a'], ['b']]);
  });
  it('never invents zero from an unknown or failed count', async () => {
    expect(() => requireExactCount({ count: null, error: null })).toThrow('unavailable');
    expect(() => requireExactCount({ count: -1, error: null })).toThrow('unavailable');
    expect(() => requireExactCount({ count: 1.5, error: null })).toThrow('unavailable');
    const error = new Error('denied');
    expect(() => requireExactCount({ count: null, error })).toThrow(error);
    await expect(
      loadExactRelationCounts(
        ['a'],
        async () => ({ count: null, error }),
        () => true,
      ),
    ).rejects.toThrow(error);
  });
  it('bounds concurrency and does not start another batch after a stale request', async () => {
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let current = true;
    const load = vi.fn(async () => {
      await gate;
      return { count: 9, error: null };
    });
    const pending = loadExactRelationCounts(['a', 'b', 'c', 'd', 'e'], load, () => current);
    expect(load).toHaveBeenCalledTimes(4);
    current = false;
    finish();
    expect(await pending).toEqual(new Map());
    expect(load).toHaveBeenCalledTimes(4);
  });
  it('rejects invalid identifiers before issuing queries', async () => {
    const load = vi.fn(async () => ({ count: 9, error: null }));
    await expect(loadExactRelationCounts(['a', null], load, () => true)).rejects.toThrow(
      'identifier',
    );
    expect(load).not.toHaveBeenCalled();
  });
});

describe('optional public organization count', () => {
  it('queries only a visible linked organization and retains exact count', async () => {
    const load = vi.fn(async () => ({ count: 1242, error: null }));
    const venue = {
      id: 'v',
      organization_id: 'o',
      organizations: { name: 'Organisation', venues: null },
    };
    expect(await withOptionalVenueOrganizationCount(venue, load)).toEqual({
      ...venue,
      organizations: { ...venue.organizations, venues: [{ count: 1242 }] },
    });
    expect(load.mock.calls).toEqual([['o']]);
  });
  it('does not query hidden or missing organizations and leaves count unknown on failure', async () => {
    const load = vi.fn(async () => ({ count: null, error: new Error('denied') }));
    expect(
      await withOptionalVenueOrganizationCount(
        { organization_id: 'id', organizations: null },
        load,
      ),
    ).toEqual({ organization_id: 'id', organizations: null });
    expect(load).not.toHaveBeenCalled();
    const visible = { organization_id: 'id', organizations: { venues: null } };
    expect(await withOptionalVenueOrganizationCount(visible, load)).toBe(visible);
  });
});
