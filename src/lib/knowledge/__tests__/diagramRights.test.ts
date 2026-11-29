import { describe, expect, it } from 'vitest';
import { reviewedDiagramRights } from '../diagramRights';
const figure = { id: 'example', title: 'Example' };
const rights = {
  ...figure,
  status: 'approved_for_draft',
  human_approved: true,
  licence: 'CC BY 4.0',
  licence_url: 'https://creativecommons.org/licenses/by/4.0/',
  attribution: 'Full credit',
  licence_scope: 'Artwork only',
  source_url: 'https://example.com/original.svg',
};
describe('recorded diagram rights', () => {
  it('requires a matching, complete, human-approved record', () => {
    expect(reviewedDiagramRights(figure, [rights])).toEqual(rights);
    for (const patch of [
      { human_approved: false },
      { status: 'pending' },
      { id: 'other' },
      { title: 'Changed artwork' },
      { attribution: '' },
      { licence_scope: '' },
      { source_url: 'javascript:alert(1)' },
    ])
      expect(reviewedDiagramRights(figure, [{ ...rights, ...patch }])).toBeUndefined();
    expect(reviewedDiagramRights(figure)).toBeUndefined();
  });
});
