import { beforeEach, describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({
  ids: [] as string[][],
  filters: [] as unknown[][],
  data: [] as { id: string; name: string; country_id: string | null }[],
  error: null as Error | null,
  throws: false,
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      expect(table).toBe('cities');
      const q = {
        select: (fields: string) => {
          expect(fields).toBe('id,name,country_id');
          return q;
        },
        in: (field: string, ids: string[]) => {
          expect(field).toBe('id');
          fixture.ids.push(ids);
          return q;
        },
        eq: (...args: unknown[]) => {
          fixture.filters.push(['eq', ...args]);
          return q;
        },
        is: (...args: unknown[]) => {
          fixture.filters.push(['is', ...args]);
          return q;
        },
        not: (...args: unknown[]) => {
          fixture.filters.push(['not', ...args]);
          return q;
        },
        then: (resolve: (result: unknown) => unknown, reject: (error: Error) => unknown) =>
          fixture.throws
            ? reject(new Error('network unavailable'))
            : resolve({ data: fixture.data, error: fixture.error }),
      };
      return q;
    },
  },
}));
import { withLinkedCityNames, withLinkedVenueCityNames } from '../withLinkedCityNames';
const ordinary = {
  city: 'Zürich',
  city_id: 'z',
  country_id: 'ch',
  is_public: true,
  safety_gated: false,
  gated_location_private: false,
};
describe('canonical spelling without broadening location visibility', () => {
  beforeEach(() => {
    fixture.ids = [];
    fixture.filters = [];
    fixture.data = [{ id: 'z', name: 'Zurich', country_id: 'ch' }];
    fixture.error = null;
    fixture.throws = false;
  });
  it('normalizes existing same-country ordinary text (and preserves row order and other fields)', async () => {
    const rows = [
      { ...ordinary, title: 'Event', marker: 1 },
      { ...ordinary, city: 'ZURICH', marker: 2 },
    ];
    expect(await withLinkedCityNames(rows)).toEqual(
      rows.map((row) => ({ ...row, city: 'Zurich' })),
    );
    expect(fixture.ids).toEqual([['z']]);
    expect(fixture.filters).toEqual([
      ['eq', 'seo_indexable', true],
      ['is', 'duplicate_of_id', null],
      ['not', 'shell_status', 'in', '(ghost,merged)'],
      ['not', 'slug', 'is', null],
      ['not', 'slug', 'like', 'tmp-%'],
      ['not', 'latitude', 'is', null],
      ['not', 'longitude', 'is', null],
    ]);
  });
  it('does not query gated, nonpublic, missing flag, blank city, or missing FK rows', async () => {
    const rows = [
      { ...ordinary, safety_gated: true },
      { ...ordinary, gated_location_private: true },
      { ...ordinary, is_public: false },
      { ...ordinary, safety_gated: null },
      { ...ordinary, city: '' },
      { ...ordinary, city_id: null },
      { ...ordinary, country_id: null },
    ];
    expect(await withLinkedCityNames(rows)).toBe(rows);
    expect(fixture.ids).toEqual([]);
  });
  it('preserves conflicting source names and country mismatches, even on valid city IDs', async () => {
    const rows = [
      { ...ordinary, city: 'Geneva' },
      { ...ordinary, country_id: 'gb' },
    ];
    expect(await withLinkedCityNames(rows)).toEqual(rows);
  });
  it('does not fill missing canonical records or absent text', async () => {
    fixture.data = [];
    const rows = [ordinary, { ...ordinary, city: null }];
    expect(await withLinkedCityNames(rows)).toEqual(rows);
  });
  it('keeps the original on returned query errors and network rejection', async () => {
    fixture.error = new Error('denied');
    expect(await withLinkedCityNames([ordinary])).toEqual([ordinary]);
    fixture.throws = true;
    expect(await withLinkedCityNames([ordinary])).toEqual([ordinary]);
  });
  it('bounds public lookup to four sets of 100 and never modifies hidden rows sharing an ID', async () => {
    const rows = Array.from({ length: 450 }, (_, i) => ({ ...ordinary, city_id: String(i) }));
    const hidden = { ...ordinary, safety_gated: true };
    expect(await withLinkedCityNames([...rows, hidden])).toEqual([...rows, hidden]);
    expect(fixture.ids.map((ids) => ids.length)).toEqual([100, 100, 100, 100]);
  });
});

describe('venues: only approved rows, without adding an is_public field', () => {
  beforeEach(() => {
    fixture.ids = [];
    fixture.filters = [];
    fixture.data = [{ id: 'z', name: 'Zurich', country_id: 'ch' }];
    fixture.error = null;
    fixture.throws = false;
  });
  const venue = {
    city: 'Zürich',
    city_id: 'z',
    country_id: 'ch',
    review_status: 'approved',
    safety_gated: false,
    gated_location_private: false,
  };
  it('respells approved venues and returns the original row shape', async () => {
    const [out] = await withLinkedVenueCityNames([venue]);
    expect(out).toEqual({ ...venue, city: 'Zurich' });
    expect(out).not.toHaveProperty('is_public');
  });
  it('leaves pending, archived and gated venues untouched', async () => {
    const rows = [
      { ...venue, review_status: 'pending' },
      { ...venue, review_status: 'archived' },
      { ...venue, safety_gated: true },
    ];
    const out = await withLinkedVenueCityNames(rows);
    expect(out).toEqual(rows);
    expect(fixture.ids).toEqual([]);
  });
});
