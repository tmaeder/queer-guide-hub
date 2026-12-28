import { describe, expect, it } from 'vitest';
import { sourceCanSupport, sourceMappingReadiness } from '../tagSourceSupport';

const current = new Set(['First saved claim.', 'Second saved claim.', 'Unmapped claim.']);
const good = {
  id: 'draft',
  source_type: 'editorial:medical',
  source_url: 'https://authority.example/source',
  claim_summary: 'Supports first claim',
  claim_passages: ['First saved claim.'],
};

describe('tag source readiness preflight', () => {
  it('distinguishes checked, current draft, missing, stale, rejected and incomplete sources', () => {
    const sources = [
      good,
      {
        ...good,
        id: 'checked',
        verified_at: '2026-12-01',
        claim_passages: ['Second saved claim.'],
      },
      { ...good, id: 'legacy', verified_at: '2026-12-01', claim_passages: [] },
      { ...good, id: 'stale', verified_at: '2026-12-01', claim_passages: ['Old passage.'] },
      { ...good, id: 'rejected', rejected_at: '2026-12-01' },
      { ...good, id: 'incomplete', source_url: '' },
      { id: 'formal', source_type: 'statute', is_public: true },
    ];
    const before = JSON.stringify(sources);
    expect(
      sourceMappingReadiness(sources, current, ['draft', 'legacy', 'stale', 'formal']),
    ).toEqual({
      editorial: 6,
      missingMappings: 1,
      staleMappings: 1,
      incompleteDetails: 1,
      verifiedCurrent: 1,
      draftCurrent: 1,
      rejected: 1,
      eligibleFormal: 1,
      mappedPassages: 2,
      selectedMappedPassages: 1,
      totalPassages: 3,
      unmappedPassages: ['Unmapped claim.'],
    });
    expect(sourceCanSupport(sources[2], current)).toBe(false);
    expect(sourceCanSupport(sources[3], current)).toBe(false);
    expect(sourceCanSupport(sources[6], current)).toBe(true);
    expect(JSON.stringify(sources)).toBe(before);
  });

  it('never claims current or stale mapping knowledge without the saved entry', () => {
    const sources = [good, { ...good, verified_at: '2026-12-01', claim_passages: [] }];
    expect(sourceMappingReadiness(sources, undefined, ['draft'])).toMatchObject({
      totalPassages: null,
      missingMappings: 1,
      staleMappings: 0,
      verifiedCurrent: 0,
      draftCurrent: 0,
      mappedPassages: 0,
      selectedMappedPassages: 0,
      unmappedPassages: [],
    });
    expect(sourceCanSupport(good, undefined)).toBe(false);
  });
});
