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
    expect(run(['bar'], null)).toEqual(['bar']);
  });
});
