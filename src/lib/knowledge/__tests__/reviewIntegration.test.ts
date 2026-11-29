import { describe, expect, it } from 'vitest';
import {
  knowledgeEditorPath,
  knowledgeReviewState,
  pendingKnowledgeReview,
  type KnowledgeReviewItem,
} from '../reviewIntegration';
const item: KnowledgeReviewItem = {
  entry: {
    id: 'e',
    batch_id: 'b',
    entity_type: 'unified_tags',
    entity_id: 'tag',
    name: 'Term',
    pilot_group: 'identity',
  },
};
describe('knowledge review integration', () => {
  it('deep-links tags and people to their existing CMS editor', () => {
    expect(knowledgeEditorPath(item.entry)).toBe(
      '/admin/content/unified_tags?edit=tag&editorTab=editorial',
    );
    expect(knowledgeEditorPath({ entity_type: 'personalities', entity_id: 'person' })).toBe(
      '/admin/content/personalities?edit=person&editorTab=editorial',
    );
  });
  it('keeps an inaccessible source pending without calling it a failed editorial assessment', () => {
    const blocked = { ...item, workerError: 'Source exceeds 500 KB limit' };
    expect(knowledgeReviewState(blocked)).toEqual({
      label: 'Validation blocked',
      detail: 'Source exceeds 500 KB limit',
    });
    expect(pendingKnowledgeReview(blocked)).toBe(true);
  });
  it('keeps medical drafts awaiting specialist review', () => {
    expect(
      knowledgeReviewState({ ...item, entry: { ...item.entry, pilot_group: 'health' } }).label,
    ).toBe('Specialist review pending');
  });
  it('distinguishes approval from publication and excludes approved items from pending decisions', () => {
    const approved = {
      ...item,
      proposal: {
        id: 'p',
        entry_id: 'e',
        status: 'approved' as const,
        checks: {},
        rubric: {},
        updated_at: '',
      },
    };
    expect(knowledgeReviewState(approved).label).toBe('Approved · unpublished');
    expect(pendingKnowledgeReview(approved)).toBe(false);
  });
});
