import { describe, it, expect } from 'vitest';
import { dropCategoryTags } from '../venueCardTags';

const run = (tags: string[], category: string | null) =>
  dropCategoryTags(
    tags.map((tag) => ({ tag })),
    category,
  ).map((t) => t.tag);

describe('dropCategoryTags', () => {
  it('drops what the category already says', () => {
    expect(run(['breakfast', 'cafe', 'coffee', 'food-service', 'queer-friendly'], 'cafe')).toEqual([
      'breakfast',
      'queer-friendly',
    ]);
    expect(run(['community-center', 'advocacy'], 'community_center')).toEqual(['advocacy']);
  });

  it('keeps tags that narrow the category or belong to another one', () => {
    expect(run(['bar', 'gay-bar', 'restaurant', 'food-service'], 'bar')).toEqual([
      'gay-bar',
      'restaurant',
      'food-service',
    ]);
  });

  it('never shows cafe and coffee side by side', () => {
    expect(run(['cafe', 'coffee'], 'bar')).toEqual(['cafe']);
    expect(run(['coffee'], 'bar')).toEqual(['coffee']);
  });

  it('leaves tags alone without a category', () => {
    expect(run(['bar', 'cafe', 'coffee'], null)).toEqual(['bar', 'cafe', 'coffee']);
    expect(run(['bar', 'cafe', 'coffee'], '')).toEqual(['bar', 'cafe', 'coffee']);
  });

  it('preserves specific subcategories, stable order and input objects', () => {
    const tags = [
      { tag: ' CAFE ', name: 'Café' },
      { tag: 'café', name: 'Café' },
      { tag: 'Coffee Shop', count: 3 },
      { tag: 'queer-owned', count: 5 },
      { tag: 'book-cafe', name: 'Book café' },
      { tag: 'cocktail-bar' },
    ];
    expect(dropCategoryTags(tags, 'cafe')).toEqual(tags.slice(3));
    expect(tags).toHaveLength(6);
    expect(run(['theatre', 'theater', 'community-theater'], 'theater')).toEqual([
      'community-theater',
    ]);
  });
});
