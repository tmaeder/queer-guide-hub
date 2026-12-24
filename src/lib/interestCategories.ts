import { Coffee, Globe, Mountain, Music, Palette, Sparkles } from '@/components/icons';

/**
 * Interest groups, in display order. Keys match the CHECK on
 * `interest_terms.category` (migration 99991797221737).
 */
export const INTEREST_CATEGORIES = [
  'going_out',
  'quieter',
  'culture',
  'active',
  'out_in_the_world',
  'scene',
] as const;

export type InterestCategory = (typeof INTEREST_CATEGORIES)[number];

export const INTEREST_CATEGORY_META: Record<
  InterestCategory,
  { labelKey: string; label: string; icon: typeof Music }
> = {
  going_out: { labelKey: 'interests.category.goingOut', label: 'Going out', icon: Music },
  quieter: { labelKey: 'interests.category.quieter', label: 'Quieter', icon: Coffee },
  culture: { labelKey: 'interests.category.culture', label: 'Culture', icon: Palette },
  active: { labelKey: 'interests.category.active', label: 'Active', icon: Mountain },
  out_in_the_world: {
    labelKey: 'interests.category.outInTheWorld',
    label: 'Out in the world',
    icon: Globe,
  },
  // Private group (interest_terms.is_private): tailors places and events, never shown.
  scene: { labelKey: 'interests.category.scene', label: 'Your scene', icon: Sparkles },
};

/** Group items by category in display order; empty groups are left out. */
export function groupByCategory<T extends { category: InterestCategory }>(
  items: readonly T[],
): Array<{ category: InterestCategory; items: T[] }> {
  return INTEREST_CATEGORIES.map((category) => ({
    category,
    items: items.filter((i) => i.category === category),
  })).filter((g) => g.items.length > 0);
}
