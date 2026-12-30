import type { TagChipItem } from '@/components/tags/TagChipRow';

const key = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-');

/**
 * Tags that only repeat the category printed above the venue's name. The tag
 * equal to the category itself is always dropped; these are its other
 * spellings and the things every such place has. A tag that narrows the
 * category (gay-bar, cocktail-bar, gay-sauna) is information and stays.
 */
const IMPLIED_BY_CATEGORY: Record<string, string[]> = {
  cafe: ['café', 'coffee', 'coffee-shop', 'food-service'],
  restaurant: ['food', 'food-service'],
  club: ['nightclub', 'nightlife'],
  bar: ['nightlife'],
  theater: ['theatre'],
  gallery: ['art-gallery'],
};

/** Card chips without the ones that say the category again. */
export function dropCategoryTags(
  tags: TagChipItem[],
  category: string | null | undefined,
): TagChipItem[] {
  const own = category ? key(category) : '';
  const drop = new Set(own ? [own, ...(IMPLIED_BY_CATEGORY[own] ?? [])] : []);
  // A bar that is also tagged "cafe" does not need "coffee" beside it.
  if (own && tags.some((t) => ['cafe', 'café'].includes(key(t.tag)))) drop.add('coffee');
  return tags.filter((t) => !drop.has(key(t.tag)));
}
