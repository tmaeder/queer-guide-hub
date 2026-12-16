import { describe, expect, it } from 'vitest';
import { contentTypeRegistry } from '../contentTypes';
import { getContentTypeGroup, getContentTypeRelationships } from '../contentTypeMap';

describe('Content type map', () => {
  it('groups every registered type without relying on all-content list inclusion', () => {
    for (const type of Object.values(contentTypeRegistry))
      expect(getContentTypeGroup(type.id), type.id).not.toBe('Other content');
    expect(getContentTypeGroup('competition_episode_results')).toBe('Competitions');
  });
  it('resolves reference views and keeps separate fields between the same types', () => {
    const edges = getContentTypeRelationships();
    expect(edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'competition_episode_results',
          target: 'competition_entrants',
        }),
        expect.objectContaining({
          source: 'competition_episode_results',
          target: 'competition_episodes',
        }),
      ]),
    );
    expect(new Set(edges.map((edge) => edge.id)).size).toBe(edges.length);
  });
  it('never exposes references to a type outside the visible registry subset', () => {
    const visible = [
      contentTypeRegistry.competition_episode_results,
      contentTypeRegistry.competition_entrants,
    ];
    expect(getContentTypeRelationships(visible)).toEqual([
      expect.objectContaining({
        source: 'competition_episode_results',
        target: 'competition_entrants',
      }),
    ]);
  });
});
