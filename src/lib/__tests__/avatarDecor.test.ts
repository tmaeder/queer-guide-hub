// src/lib/__tests__/avatarDecor.test.ts
import { describe, it, expect, vi } from 'vitest';
import {
  EMPTY_DECOR,
  arcPath,
  createDecorLoader,
  decorLabel,
  pinSide,
  ringArcs,
  type AvatarDecorData,
} from '@/lib/avatarDecor';
import type { PrideFlag } from '@/lib/flags';

const flag = (id: string, weights: number[]): PrideFlag => ({
  id,
  nameKey: id,
  nameEn: id,
  identityTagSlugs: [],
  stripes: weights.map((weight, i) => ({ hex: `#00000${i}`, weight })),
});

describe('createDecorLoader', () => {
  it('batches loads from one tick into one fetch, deduping ids', async () => {
    const fetchBatch = vi.fn(
      async (ids: string[]) =>
        new Map<string, AvatarDecorData>(ids.map((id) => [id, { flagIds: [id], hanky: [] }])),
    );
    const load = createDecorLoader(fetchBatch);
    const [a, b, a2] = await Promise.all([load('a'), load('b'), load('a')]);
    expect(fetchBatch).toHaveBeenCalledTimes(1);
    expect(fetchBatch.mock.calls[0][0]).toEqual(['a', 'b']);
    expect(a.flagIds).toEqual(['a']);
    expect(b.flagIds).toEqual(['b']);
    expect(a2).toBe(a);
  });

  it('splits more than 100 ids into chunks of 100', async () => {
    const fetchBatch = vi.fn(async (_ids: string[]) => new Map<string, AvatarDecorData>());
    const load = createDecorLoader(fetchBatch);
    await Promise.all(Array.from({ length: 150 }, (_, i) => load(`u${i}`)));
    expect(fetchBatch.mock.calls.map((c) => c[0].length)).toEqual([100, 50]);
  });

  it('resolves an id the server did not return to EMPTY_DECOR', async () => {
    const load = createDecorLoader(async () => new Map());
    expect(await load('missing')).toBe(EMPTY_DECOR);
  });

  it('rejects every waiter of a failed batch', async () => {
    const load = createDecorLoader(async () => {
      throw new Error('boom');
    });
    const results = await Promise.allSettled([load('a'), load('b')]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    for (const r of results) {
      expect((r as PromiseRejectedResult).reason.message).toBe('boom');
    }
  });

  it('isolates a failed chunk from the other chunks', async () => {
    const load = createDecorLoader(async (ids) => {
      if (ids.length === 100) throw new Error('boom');
      return new Map<string, AvatarDecorData>();
    });
    const results = await Promise.allSettled(Array.from({ length: 150 }, (_, i) => load(`u${i}`)));
    expect(results.slice(0, 100).every((r) => r.status === 'rejected')).toBe(true);
    const rest = results.slice(100);
    expect(rest.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(
      rest.every((r) => (r as PromiseFulfilledResult<AvatarDecorData>).value === EMPTY_DECOR),
    ).toBe(true);
  });

  it('deep-freezes EMPTY_DECOR', () => {
    expect(Object.isFrozen(EMPTY_DECOR.flagIds) && Object.isFrozen(EMPTY_DECOR.hanky)).toBe(true);
  });
});

describe('ringArcs', () => {
  it('defaults a missing stripe weight to 1', () => {
    const f = {
      ...flag('w', []),
      stripes: [{ hex: '#000000' }, { hex: '#000001', weight: 3 }],
    } as PrideFlag;
    expect(ringArcs([f], 8).map((a) => a.width)).toEqual([2, 6]);
  });

  it('splits one flag band by stripe weight, full circle', () => {
    const arcs = ringArcs([flag('bi', [2, 1, 2])], 10);
    expect(arcs.map((a) => a.width)).toEqual([4, 2, 4]);
    expect(arcs.map((a) => a.r)).toEqual([48, 45, 42]);
    expect(arcs.every((a) => a.start === 0 && a.end === 1)).toBe(true);
  });

  it('gives each flag an equal sector', () => {
    const arcs = ringArcs([flag('a', [1]), flag('b', [1])], 10);
    expect(arcs.map((a) => [a.start, a.end])).toEqual([
      [0, 0.5],
      [0.5, 1],
    ]);
  });
});

describe('arcPath', () => {
  it('honours a non-zero start', () => {
    expect(arcPath(40, 0.25, 0.5)).toBe('M 90 50 A 40 40 0 0 1 50 90');
  });
  it("draws a clockwise quarter arc from 12 o'clock", () => {
    expect(arcPath(40, 0, 0.25)).toBe('M 50 10 A 40 40 0 0 1 90 50');
  });
  it('uses the large-arc flag above half a turn', () => {
    expect(arcPath(40, 0, 0.75)).toContain(' 0 1 1 ');
  });
});

describe('pinSide', () => {
  it('combines worn sides', () => {
    expect(pinSide(['left'])).toBe('left');
    expect(pinSide(['right', 'right'])).toBe('right');
    expect(pinSide(['left', 'right'])).toBe('both');
    expect(pinSide(['both'])).toBe('both');
  });
});

describe('decorLabel', () => {
  it('names flags and the first hanky colour with its side', () => {
    expect(
      decorLabel(
        ['Progress pride', 'Transgender pride'],
        [
          { colorEn: 'Navy blue', meaningEn: 'Anal sex', side: 'left' },
          { colorEn: 'Grey', meaningEn: 'Bondage', side: 'right' },
        ],
      ),
    ).toBe(
      'Flags: Progress pride, Transgender pride. Hanky: Navy blue (Anal sex), top, and 1 more.',
    );
  });
  it('says a single right-side hanky without "more"', () => {
    expect(decorLabel([], [{ colorEn: 'Grey', meaningEn: 'Bondage', side: 'right' }])).toBe(
      'Hanky: Grey (Bondage), bottom.',
    );
  });
  it('says either for a both-sides hanky', () => {
    expect(decorLabel([], [{ colorEn: 'Grey', meaningEn: 'Bondage', side: 'both' }])).toBe(
      'Hanky: Grey (Bondage), either.',
    );
  });
  it('labels flags alone', () => {
    expect(decorLabel(['A'], [])).toBe('Flags: A.');
  });
  it('is empty when there is nothing to say', () => {
    expect(decorLabel([], [])).toBe('');
  });
});
