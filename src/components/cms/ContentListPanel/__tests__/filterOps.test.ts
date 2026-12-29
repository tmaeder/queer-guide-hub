import { applyContentSearch } from '../filterOps';
import { describe, it, expect, vi } from 'vitest';
import {
  applyFilter,
  applyFilters,
  applySorts,
  applyArchivedView,
  applyMergedView,
  applyEmbeddedLiveScope,
  type QueryBuilderLike,
} from '../filterOps';
import type { Filter } from '../viewSpec';

/**
 * Records every builder call instead of hitting the network, so the exact
 * PostgREST translation is asserted rather than assumed.
 */
type Call = [string, ...unknown[]];

interface Stub extends QueryBuilderLike<Stub> {
  calls: Call[];
}

function stub(): { q: Stub; calls: Call[] } {
  const calls: Call[] = [];
  const rec =
    (name: string) =>
    (...args: unknown[]): Stub => {
      calls.push([name, ...args]);
      return q;
    };
  const q: Stub = {
    calls,
    eq: rec('eq'),
    neq: rec('neq'),
    gt: rec('gt'),
    gte: rec('gte'),
    lt: rec('lt'),
    lte: rec('lte'),
    ilike: rec('ilike'),
    not: rec('not'),
    is: rec('is'),
    in: rec('in'),
    contains: rec('contains'),
    overlaps: rec('overlaps'),
    or: rec('or'),
    // Flattened so assertions read ['order', col, ascending].
    order: (c: string, o: { ascending: boolean }) => {
      calls.push(['order', c, o.ascending]);
      return q;
    },
  };
  return { q, calls };
}

const filter = (over: Partial<Filter> & Pick<Filter, 'field' | 'op'>): Filter => ({
  id: 'x',
  ...over,
});

describe('presence operators', () => {
  it('is_empty and is_not_empty carry no value', () => {
    const a = stub();
    applyFilter(a.q, filter({ field: 'city', op: 'is_empty' }));
    expect(a.calls).toEqual([['is', 'city', null]]);

    const b = stub();
    applyFilter(b.q, filter({ field: 'city', op: 'is_not_empty' }));
    expect(b.calls).toEqual([['not', 'city', 'is', null]]);
  });

  it('booleans map to eq true/false', () => {
    const t = stub();
    applyFilter(t.q, filter({ field: 'verified', op: 'is_true' }));
    expect(t.calls).toEqual([['eq', 'verified', true]]);
  });
});

describe('text operators', () => {
  it('contains wraps in wildcards', () => {
    const s = stub();
    applyFilter(s.q, filter({ field: 'name', op: 'contains', value: 'berg' }));
    expect(s.calls).toEqual([['ilike', 'name', '%berg%']]);
  });

  it('starts_with anchors the left side', () => {
    const s = stub();
    applyFilter(s.q, filter({ field: 'name', op: 'starts_with', value: 'Ber' }));
    expect(s.calls).toEqual([['ilike', 'name', 'Ber%']]);
  });

  it('escapes LIKE wildcards the user typed literally', () => {
    // Searching for "50%" must not become "match anything".
    const s = stub();
    applyFilter(s.q, filter({ field: 'name', op: 'contains', value: '50% _off' }));
    expect(s.calls).toEqual([['ilike', 'name', '%50\\% \\_off%']]);
  });
});

describe('set operators', () => {
  it('in passes the list through', () => {
    const s = stub();
    applyFilter(s.q, filter({ field: 'category', op: 'in', value: ['bar', 'club'] }));
    expect(s.calls).toEqual([['in', 'category', ['bar', 'club']]]);
  });

  it('an empty selection is a no-op, not "match nothing"', () => {
    // Opening the picker and choosing nothing yet must not blank the list.
    const s = stub();
    applyFilter(s.q, filter({ field: 'category', op: 'in', value: [] }));
    expect(s.calls).toEqual([]);
  });

  it('has_all is containment and has_any is overlap', () => {
    const all = stub();
    applyFilter(all.q, filter({ field: 'amenities', op: 'has_all', value: ['wifi', 'bar'] }));
    expect(all.calls).toEqual([['contains', 'amenities', ['wifi', 'bar']]]);

    const any = stub();
    applyFilter(any.q, filter({ field: 'amenities', op: 'has_any', value: ['wifi', 'bar'] }));
    expect(any.calls).toEqual([['overlaps', 'amenities', ['wifi', 'bar']]]);
  });

  it('drops blank entries from a list', () => {
    const s = stub();
    applyFilter(s.q, filter({ field: 'category', op: 'in', value: ['bar', '', null] }));
    expect(s.calls).toEqual([['in', 'category', ['bar']]]);
  });
});

describe('range operators', () => {
  it('between accepts from/to and min/max', () => {
    const d = stub();
    applyFilter(d.q, filter({ field: 'starts_at', op: 'between', value: { from: 'a', to: 'b' } }));
    expect(d.calls).toEqual([
      ['gte', 'starts_at', 'a'],
      ['lte', 'starts_at', 'b'],
    ]);

    const n = stub();
    applyFilter(n.q, filter({ field: 'price', op: 'between', value: { min: 1, max: 4 } }));
    expect(n.calls).toEqual([
      ['gte', 'price', 1],
      ['lte', 'price', 4],
    ]);
  });

  it('filters the full displayed calendar day for datetime fields', () => {
    const s = stub();
    applyFilters(
      s.q,
      [filter({ field: 'start_date', op: 'on', value: '2026-12-30' })],
      [{ name: 'start_date', type: 'datetime' }],
    );
    const start = new Date(2026, 11, 30);
    const next = new Date(2026, 11, 31);
    expect(s.calls).toEqual([
      ['gte', 'start_date', start.toISOString()],
      ['lt', 'start_date', next.toISOString()],
    ]);

    // Evaluate the exact emitted half-open range against midnight, midday,
    // the last millisecond, and the following day's midnight.
    const rows = [
      new Date(start.getTime() - 1),
      start,
      new Date(2026, 11, 30, 12),
      new Date(next.getTime() - 1),
      next,
    ];
    const lo = Date.parse(String(s.calls[0][2]));
    const hi = Date.parse(String(s.calls[1][2]));
    expect(rows.map((row) => row.getTime() >= lo && row.getTime() < hi)).toEqual([
      false, true, true, true, false,
    ]);
  });

  it('includes the entire last day of a datetime range and handles year rollover', () => {
    const s = stub();
    applyFilter(
      s.q,
      filter({
        field: 'start_date',
        op: 'between',
        value: { from: '2026-12-30', to: '2026-12-31' },
      }),
      'datetime',
    );
    expect(s.calls).toEqual([
      ['gte', 'start_date', new Date(2026, 11, 30).toISOString()],
      ['lt', 'start_date', new Date(2027, 0, 1).toISOString()],
    ]);
  });

  it('uses calendar boundaries for leap day and both DST transition dates', () => {
    for (const [day, lo, hi] of [
      ['2028-02-29', new Date(2028, 1, 29), new Date(2028, 2, 1)],
      ['2026-03-29', new Date(2026, 2, 29), new Date(2026, 2, 30)],
      ['2026-10-25', new Date(2026, 9, 25), new Date(2026, 9, 26)],
    ] as const) {
      const s = stub();
      applyFilter(s.q, filter({ field: 'start_date', op: 'on', value: day }), 'datetime');
      expect(s.calls).toEqual([
        ['gte', 'start_date', lo.toISOString()],
        ['lt', 'start_date', hi.toISOString()],
      ]);
    }
  });

  it('retains literal calendar comparisons on DATE columns and numeric ranges', () => {
    const d = stub();
    applyFilter(d.q, filter({ field: 'birth_date', op: 'on', value: '2026-12-30' }), 'date');
    applyFilter(
      d.q,
      filter({
        field: 'birth_date',
        op: 'between',
        value: { from: '2026-12-30', to: '2026-12-31' },
      }),
      'date',
    );
    expect(d.calls).toEqual([
      ['eq', 'birth_date', '2026-12-30'],
      ['gte', 'birth_date', '2026-12-30'],
      ['lte', 'birth_date', '2026-12-31'],
    ]);

    const n = stub();
    applyFilter(
      n.q,
      filter({ field: 'price', op: 'between', value: { min: 0, max: 4 } }),
      'number',
    );
    expect(n.calls).toEqual([
      ['gte', 'price', 0],
      ['lte', 'price', 4],
    ]);
  });

  it('handles one-sided datetime ranges without inventing a missing bound', () => {
    const a = stub();
    applyFilter(
      a.q,
      filter({ field: 'start_date', op: 'between', value: { to: '2026-12-30' } }),
      'datetime',
    );
    expect(a.calls).toEqual([['lt', 'start_date', new Date(2026, 11, 31).toISOString()]]);

    const b = stub();
    applyFilter(
      b.q,
      filter({ field: 'start_date', op: 'between', value: { from: '2026-12-30' } }),
      'datetime',
    );
    expect(b.calls).toEqual([['gte', 'start_date', new Date(2026, 11, 30).toISOString()]]);
  });

  it('preserves old exact timestamp values rather than rounding them to calendar days', () => {
    const s = stub();
    const value = '2026-12-30T12:34:56Z';
    applyFilter(s.q, filter({ field: 'start_date', op: 'on', value }), 'datetime');
    applyFilter(
      s.q,
      filter({ field: 'start_date', op: 'between', value: { from: value, to: value } }),
      'datetime',
    );
    expect(s.calls).toEqual([
      ['eq', 'start_date', value],
      ['gte', 'start_date', value],
      ['lte', 'start_date', value],
    ]);
  });

  it('applies a one-sided range', () => {
    const s = stub();
    applyFilter(s.q, filter({ field: 'price', op: 'between', value: { min: 2 } }));
    expect(s.calls).toEqual([['gte', 'price', 2]]);
  });

  it('treats 0 as a real bound, not as blank', () => {
    const s = stub();
    applyFilter(s.q, filter({ field: 'price', op: 'between', value: { min: 0, max: 0 } }));
    expect(s.calls).toEqual([
      ['gte', 'price', 0],
      ['lte', 'price', 0],
    ]);
  });

  it('maps before/after onto lte/gte', () => {
    const s = stub();
    applyFilters(s.q, [
      filter({ field: 'd', op: 'after', value: '2026-01-01' }),
      filter({ field: 'd', op: 'before', value: '2026-02-01' }),
    ]);
    expect(s.calls).toEqual([
      ['gte', 'd', '2026-01-01'],
      ['lte', 'd', '2026-02-01'],
    ]);
  });
});

describe('half-typed rows', () => {
  it('a filter with no value yet does not touch the query', () => {
    const s = stub();
    applyFilters(s.q, [
      filter({ field: 'name', op: 'contains', value: '' }),
      filter({ field: 'name', op: 'eq' }),
    ]);
    expect(s.calls).toEqual([]);
  });

  it('but false is a real value', () => {
    const s = stub();
    applyFilter(s.q, filter({ field: 'verified', op: 'eq', value: false }));
    expect(s.calls).toEqual([['eq', 'verified', false]]);
  });
});

describe('applySorts', () => {
  it('preserves precedence and resolves the column name', () => {
    const s = stub();
    applySorts(
      s.q,
      [
        { field: 'title', dir: 'asc' },
        { field: 'updated_at', dir: 'desc' },
      ],
      (f) => (f === 'title' ? 'name' : f),
    );
    expect(s.calls).toEqual([
      ['order', 'name', true],
      ['order', 'updated_at', false],
    ]);
  });
});

describe('applyArchivedView', () => {
  const PRESENT = { column: 'archived_at', predicate: 'present' as const, label: 'Archived' };
  const EQUALS = { column: 'review_status', value: 'archived', label: 'Archived' };

  it('present: live is a NULL check, archived is its inverse', () => {
    const a = stub();
    applyArchivedView(a.q, PRESENT, 'live');
    expect(a.calls).toEqual([['is', 'archived_at', null]]);

    const b = stub();
    applyArchivedView(b.q, PRESENT, 'archived');
    expect(b.calls).toEqual([['not', 'archived_at', 'is', null]]);
  });

  it('equals: archived is a plain eq', () => {
    const { q, calls } = stub();
    applyArchivedView(q, EQUALS, 'archived');
    expect(calls).toEqual([['eq', 'review_status', 'archived']]);
  });

  it('equals: LIVE is NULL-safe, never a bare neq', () => {
    // `review_status <> 'archived'` is NULL for a NULL status, so PostgREST
    // drops those rows. A bare .neq() would hide every row whose status has
    // never been set — the list reads as empty rather than as wrong, which is
    // the expensive direction. Same defect usePageFetchers already fixed.
    const { q, calls } = stub();
    applyArchivedView(q, EQUALS, 'live');
    expect(calls).toEqual([['or', 'review_status.is.null,review_status.neq.archived']]);
    expect(calls.some(([m]) => m === 'neq')).toBe(false);
  });

  it('all applies nothing, so the archived slice is reachable', () => {
    const { q, calls } = stub();
    applyArchivedView(q, EQUALS, 'all');
    expect(calls).toEqual([]);
  });

  it('a type with no archive block is untouched in every view', () => {
    // Countries. A predicate here would filter on a column that does not exist
    // and PostgREST would 400 the whole list.
    for (const view of ['live', 'archived', 'all'] as const) {
      const { q, calls } = stub();
      applyArchivedView(q, undefined, view);
      expect(calls, `view=${view}`).toEqual([]);
    }
  });

  it('an equals block with no value is left alone rather than guessed at', () => {
    const { q, calls } = stub();
    applyArchivedView(q, { column: 'status' }, 'live');
    expect(calls).toEqual([]);
  });
});

describe('applyMergedView', () => {
  const MERGE = { column: 'duplicate_of_id' };

  it('unmerged is a NULL check, merged is its exact inverse', () => {
    const a = stub();
    applyMergedView(a.q, MERGE, 'unmerged');
    expect(a.calls).toEqual([['is', 'duplicate_of_id', null]]);

    const b = stub();
    applyMergedView(b.q, MERGE, 'merged');
    expect(b.calls).toEqual([['not', 'duplicate_of_id', 'is', null]]);
  });

  it('never reaches for neq or or', () => {
    // Unlike the `equals` archive shape, IS NULL / IS NOT NULL are exact
    // complements over every row, so the NULL-safety dance has nothing to fix
    // here. A `.neq()` rewrite would have nothing to compare against and would
    // reintroduce the very bug applyArchivedView's `or` exists to avoid.
    for (const view of ['unmerged', 'merged', 'all'] as const) {
      const { q, calls } = stub();
      applyMergedView(q, MERGE, view);
      expect(calls.some(([m]) => m === 'neq' || m === 'or')).toBe(false);
    }
  });

  it('`all` is how a merged row stays reachable', () => {
    // The merged slice is the entry point for reviewing or undoing a bad
    // merge, so hiding is a default and never a wall.
    const { q, calls } = stub();
    applyMergedView(q, MERGE, 'all');
    expect(calls).toEqual([]);
  });

  it('emits NOTHING for a type with no merge column, in every view', () => {
    // The expensive direction: `duplicate_of_id=is.null` against a table
    // without the column is a PostgREST 400, and loadAllTypes only logs the
    // error — that type would silently vanish from All content.
    for (const view of ['unmerged', 'merged', 'all'] as const) {
      const { q, calls } = stub();
      applyMergedView(q, undefined, view);
      expect(calls).toEqual([]);
    }
  });

  it('composes with the archive slice rather than replacing it', () => {
    // A row can be archived AND merged away; the two axes are independent.
    const { q, calls } = stub();
    applyArchivedView(q, { column: 'shell_status', value: 'ghost' }, 'live');
    applyMergedView(q, MERGE, 'unmerged');
    expect(calls).toEqual([
      ['or', 'shell_status.is.null,shell_status.neq.ghost'],
      ['is', 'duplicate_of_id', null],
    ]);
  });
});

describe('applyEmbeddedLiveScope', () => {
  it('scopes the embed to unmerged, NULL-safe unarchived rows', () => {
    // The venues config shape: merge on duplicate_of_id, archive by status.
    const { q, calls } = stub();
    applyEmbeddedLiveScope(q, 'venues', {
      merge: { column: 'duplicate_of_id' },
      lifecycle: { archive: { column: 'review_status', value: 'archived' } },
    });
    expect(calls).toEqual([
      ['is', 'venues.duplicate_of_id', null],
      ['or', 'review_status.is.null,review_status.neq.archived', { referencedTable: 'venues' }],
    ]);
  });

  it('present archive: NULL check on the embedded column', () => {
    const { q, calls } = stub();
    applyEmbeddedLiveScope(q, 'hotels', {
      lifecycle: { archive: { column: 'archived_at', predicate: 'present' } },
    });
    expect(calls).toEqual([['is', 'hotels.archived_at', null]]);
  });

  it('emits nothing for a type with neither capability', () => {
    const { q, calls } = stub();
    applyEmbeddedLiveScope(q, 'tags', {});
    expect(calls).toEqual([]);
  });
});

describe('multi-column Organisation search', () => {
  it('quotes search values containing PostgREST delimiters', () => {
    const query = { or: vi.fn().mockReturnThis(), ilike: vi.fn().mockReturnThis() };
    const config = { titleField: 'name', listSearchFields: ['name', 'website_domain', 'slug'] };
    applyContentSearch(query as never, config as never, 'shop,example("brand")');
    expect(query.or).toHaveBeenCalledWith(
      'name.ilike."%shop,example(\\"brand\\")%",website_domain.ilike."%shop,example(\\"brand\\")%",slug.ilike."%shop,example(\\"brand\\")%"',
    );
    expect(query.ilike).not.toHaveBeenCalled();
  });
});
