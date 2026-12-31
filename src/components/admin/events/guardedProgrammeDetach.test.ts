import { beforeEach, describe, expect, it, vi } from 'vitest';
import { untypedFrom } from '@/integrations/supabase/untyped';
import {
  canDetachProgrammeChild,
  detachProgrammeChild,
  type ProgrammeChildSnapshot,
} from './guardedProgrammeDetach';

vi.mock('@/integrations/supabase/untyped', () => ({ untypedFrom: vi.fn() }));

const child = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const parent = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const snapshot: ProgrammeChildSnapshot = {
  id: child,
  parent_event_id: parent,
  updated_at: '2026-12-31T07:20:25.770052+00:00',
  is_public: true,
  seo_indexable: true,
  safety_gated: false,
  gated_location_private: false,
  duplicate_of_id: null,
  age_restriction: null,
  review_status: 'approved',
  relationship: { at: '2026-12-15T05:43:03.044526+00:00', value: parent, source: 'linker' },
};

const query = {
  update: vi.fn(),
  eq: vi.fn(),
  is: vi.fn(),
  select: vi.fn(),
  single: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(untypedFrom).mockReturnValue(query as unknown as ReturnType<typeof untypedFrom>);
  query.update.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.is.mockReturnValue(query);
  query.select.mockReturnValue(query);
  query.single.mockResolvedValue({ data: { id: child, parent_event_id: null }, error: null });
});

describe('guarded programme child detach', () => {
  it('writes only the relationship, using exact parent, relationship revision and eligibility predicates', async () => {
    await detachProgrammeChild(snapshot);
    expect(untypedFrom).toHaveBeenCalledExactlyOnceWith('events');
    expect(query.update).toHaveBeenCalledExactlyOnceWith({ parent_event_id: null });
    expect(query.eq.mock.calls).toEqual([
      ['id', child],
      ['parent_event_id', parent],
      ['updated_at', snapshot.updated_at],
      ['field_provenance->parent_event_id->>at', snapshot.relationship!.at],
      ['field_provenance->parent_event_id->>value', parent],
      ['field_provenance->parent_event_id->>source', 'linker'],
      ['is_public', true],
      ['seo_indexable', true],
      ['safety_gated', false],
      ['gated_location_private', false],
      ['review_status', 'approved'],
    ]);
    expect(query.is.mock.calls).toEqual([
      ['duplicate_of_id', null],
      ['age_restriction', null],
    ]);
    expect(query.select).toHaveBeenCalledExactlyOnceWith('id,parent_event_id');
    expect(query.single).toHaveBeenCalledTimes(1);
  });

  it.each([
    { parent_event_id: null },
    { updated_at: null },
    { relationship: null },
    { relationship: { at: 'invalid', source: 'linker', value: parent } },
    { relationship: { at: snapshot.relationship!.at, source: 'linker', value: child } },
    { is_public: false },
    { seo_indexable: false },
    { safety_gated: true },
    { gated_location_private: true },
    { duplicate_of_id: parent },
    { age_restriction: '18+' },
    { review_status: 'pending' },
  ])('refuses ineligible snapshot %o before any network action', async (patch) => {
    const changed = { ...snapshot, ...patch };
    expect(canDetachProgrammeChild(changed)).toBe(false);
    await expect(detachProgrammeChild(changed)).rejects.toThrow();
    expect(untypedFrom).not.toHaveBeenCalled();
  });

  it.each([
    { data: null, error: { code: 'PGRST116' } },
    { data: null, error: { code: '42501' } },
    { data: [], error: null },
    { data: [{ id: child }, { id: parent }], error: null },
    { data: { id: parent, parent_event_id: null }, error: null },
    { data: { id: child, parent_event_id: parent }, error: null },
  ])('reports a stale/denied/malformed or non-detached response %o', async (result) => {
    query.single.mockResolvedValueOnce(result);
    await expect(detachProgrammeChild(snapshot)).rejects.toThrow('Reload');
    expect(query.update).toHaveBeenCalledTimes(1);
  });
});
