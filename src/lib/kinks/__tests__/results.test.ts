import { describe, expect, it } from 'vitest';
import {
  archetypeScores,
  categoryScores,
  peerMatch,
  roleLeans,
  type ScoredRow,
} from '@/lib/kinks/results';
import type { KinkCategory, KinkItem } from '@/lib/kinks/types';

const cat = (id: string, slug: string) =>
  ({ id, slug, label: slug, label_i18n: {}, axis: 'general' }) as unknown as KinkCategory;
const item = (category_id: string, slug: string) =>
  ({ id: slug, category_id, slug, label: slug, label_i18n: {} }) as unknown as KinkItem;
const row = (
  category_slug: string,
  item_slug: string,
  rating: ScoredRow['rating'],
  side: ScoredRow['side'] = 'general',
): ScoredRow => ({ category_slug, item_slug, rating, side });

describe('categoryScores', () => {
  it('averages the best positive rating over every item, unrated counts as zero', () => {
    const cats = [cat('c1', 'impact')];
    const items = new Map([
      ['c1', [item('c1', 'a'), item('c1', 'b'), item('c1', 'c'), item('c1', 'd')]],
    ]);
    const rows = [
      row('impact', 'a', 'favorite', 'giving'),
      row('impact', 'a', 'maybe', 'receiving'), // best side wins
      row('impact', 'b', 'like'),
      row('impact', 'c', 'hard_limit'),
    ];
    expect(categoryScores(rows, cats, items)).toEqual([
      { slug: 'impact', score: 44, positives: 2, items: 4 }, // (1 + 0.75) / 4
    ]);
  });
});

describe('roleLeans', () => {
  it('splits positive weight per axis and drops axes with no data', () => {
    const leans = roleLeans([
      row('p', 'x', 'favorite', 'dominant'),
      row('p', 'y', 'like', 'dominant'),
      row('p', 'z', 'like', 'submissive'),
    ]);
    expect(leans).toEqual([{ a: 'dominant', b: 'submissive', pctA: 70, total: 2.5 }]);
  });
});

describe('peerMatch', () => {
  it('matches complementary sides and never counts an item I vetoed', () => {
    const mine = [
      row('impact', 'spank', 'like', 'giving'),
      row('impact', 'flog', 'favorite', 'giving'),
      row('impact', 'cane', 'hard_limit', 'giving'),
      row('hidden', 'secret', 'favorite'),
    ];
    const theirs = [
      row('impact', 'spank', 'favorite', 'receiving'), // complement → shared
      row('impact', 'flog', 'like', 'giving'), // same side → not shared
      row('impact', 'cane', 'favorite', 'receiving'), // I vetoed → not shared
    ];
    const m = peerMatch(mine, theirs);
    expect(m.shared.map((r) => r.item_slug)).toEqual(['spank']);
    // union over categories they show: spank, flog, cane (my 'hidden' category ignored)
    expect(m.percent).toBe(33);
    expect(m.byCategory.get('impact')).toBe(1);
  });

  it('has no percentage when they show nothing', () => {
    expect(peerMatch([row('a', 'b', 'like')], []).percent).toBeNull();
  });
});

describe('archetypeScores', () => {
  it('reads roles off the matching side and derives switch', () => {
    const cats = [cat('c1', 'power-dynamics'), cat('c2', 'romance-x')];
    const items = new Map([
      ['c1', [item('c1', 'orders'), item('c1', 'collar')]],
      ['c2', [item('c2', 'kiss')]],
    ]);
    const s = archetypeScores(
      [
        row('power-dynamics', 'orders', 'favorite', 'dominant'),
        row('power-dynamics', 'collar', 'favorite', 'dominant'),
        row('power-dynamics', 'orders', 'like', 'submissive'),
      ],
      cats,
      items,
    );
    expect(s.get('dominant')).toBe(100);
    expect(s.get('submissive')).toBe(38); // 0.75 / 2
    expect(s.get('switch')).toBe(62); // sqrt(100 * 38)
    expect(s.get('adventurer')).toBe(50); // 1 of 2 categories
  });
});
