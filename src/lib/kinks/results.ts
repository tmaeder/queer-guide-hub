// Scoring for the interests & boundaries results view. Pure, client-side:
// it only ever reads rows the viewer is already allowed to see (their own
// ratings, or another member's tier-filtered visible list).
import type { KinkCategory, KinkItem, KinkRatingValue, KinkSide } from '@/lib/kinks/types';

export interface ScoredRow {
  category_slug: string;
  item_slug: string;
  side: KinkSide;
  rating: KinkRatingValue;
  needs_discussion?: boolean;
}

/** How much a rating says "yes". No and hard limit score zero. */
export const RATING_WEIGHT: Record<KinkRatingValue, number> = {
  favorite: 1,
  like: 0.75,
  curious: 0.5,
  maybe: 0.25,
  no: 0,
  hard_limit: 0,
};

export const isPositive = (r: KinkRatingValue) => RATING_WEIGHT[r] > 0;

export interface CategoryScore {
  slug: string;
  /** 0-100: mean over every item in the category of its strongest positive rating. */
  score: number;
  positives: number;
  items: number;
}

/**
 * One score per category. Unrated items count as zero, so the score reads as
 * "how much of this category you are into" and stays comparable between a full
 * own list and another member's positives-only visible list.
 */
export function categoryScores(
  rows: ScoredRow[],
  categories: KinkCategory[],
  itemsByCategory: Map<string, KinkItem[]>,
): CategoryScore[] {
  const best = new Map<string, number>(); // `${cat}:${item}` -> max weight
  for (const r of rows) {
    const key = `${r.category_slug}:${r.item_slug}`;
    best.set(key, Math.max(best.get(key) ?? 0, RATING_WEIGHT[r.rating]));
  }
  return categories.map((c) => {
    const items = itemsByCategory.get(c.id) ?? [];
    let sum = 0;
    let positives = 0;
    for (const it of items) {
      const w = best.get(`${c.slug}:${it.slug}`) ?? 0;
      sum += w;
      if (w > 0) positives++;
    }
    return {
      slug: c.slug,
      score: items.length ? Math.round((sum / items.length) * 100) : 0,
      positives,
      items: items.length,
    };
  });
}

export const LEAN_PAIRS = [
  ['dominant', 'submissive'],
  ['giving', 'receiving'],
  ['self', 'partner'],
] as const satisfies readonly (readonly [KinkSide, KinkSide])[];

export interface Lean {
  a: KinkSide;
  b: KinkSide;
  /** Share of positive weight on side `a`, 0-100. */
  pctA: number;
  total: number;
}

/** Role lean per axis, from positive ratings only. Axes with no data are left out. */
export function roleLeans(rows: ScoredRow[]): Lean[] {
  const w = new Map<KinkSide, number>();
  for (const r of rows) w.set(r.side, (w.get(r.side) ?? 0) + RATING_WEIGHT[r.rating]);
  return LEAN_PAIRS.flatMap(([a, b]) => {
    const wa = w.get(a) ?? 0;
    const wb = w.get(b) ?? 0;
    const total = wa + wb;
    return total > 0 ? [{ a, b, pctA: Math.round((wa / total) * 100), total }] : [];
  });
}

const COMPLEMENT: Record<KinkSide, KinkSide> = {
  general: 'general',
  giving: 'receiving',
  receiving: 'giving',
  self: 'partner',
  partner: 'self',
  dominant: 'submissive',
  submissive: 'dominant',
};

export interface PeerMatch {
  /** 0-100; null when they show nothing to compare against. */
  percent: number | null;
  shared: ScoredRow[];
  /** Shared item count per category slug. */
  byCategory: Map<string, number>;
}

/**
 * Overlap between my ratings and what another member shows me, matched the way
 * `kink_compare` matches: same item, complementary side, both positive, and
 * nothing I vetoed. Scored only over categories they show, so a hidden category
 * never counts as a mismatch.
 */
export function peerMatch(mine: ScoredRow[], theirs: ScoredRow[]): PeerMatch {
  const vetoed = new Set(mine.filter((r) => !isPositive(r.rating)).map((r) => r.item_slug));
  const myPos = new Set(
    mine.filter((r) => isPositive(r.rating)).map((r) => `${r.item_slug}:${r.side}`),
  );
  const shownCats = new Set(theirs.map((r) => r.category_slug));

  const shared: ScoredRow[] = [];
  const sharedItems = new Set<string>();
  for (const r of theirs) {
    if (!isPositive(r.rating) || vetoed.has(r.item_slug)) continue;
    if (!myPos.has(`${r.item_slug}:${COMPLEMENT[r.side]}`)) continue;
    shared.push(r);
    sharedItems.add(r.item_slug);
  }

  const union = new Set<string>();
  for (const r of theirs) if (isPositive(r.rating)) union.add(r.item_slug);
  for (const r of mine)
    if (isPositive(r.rating) && shownCats.has(r.category_slug)) union.add(r.item_slug);

  const byCategory = new Map<string, number>();
  const counted = new Set<string>();
  for (const r of shared) {
    if (counted.has(r.item_slug)) continue;
    counted.add(r.item_slug);
    byCategory.set(r.category_slug, (byCategory.get(r.category_slug) ?? 0) + 1);
  }

  return {
    percent: union.size ? Math.round((sharedItems.size / union.size) * 100) : null,
    shared,
    byCategory,
  };
}

interface ArchetypePart {
  category: string;
  /** null = strongest rating on any side. */
  side: KinkSide | null;
}

/**
 * Roles read off the checklist, bdsmtest-style. Each is built only from
 * categories whose meaning is unambiguous for that side; `switch` and
 * `adventurer` are derived below. Labels are English defaults for i18n.
 */
export const ARCHETYPES: { key: string; label: string; parts: ArchetypePart[] }[] = [
  {
    key: 'dominant',
    label: 'Dominant',
    parts: [
      { category: 'power-dynamics', side: 'dominant' },
      { category: 'cnc-scenarios', side: 'dominant' },
    ],
  },
  {
    key: 'submissive',
    label: 'Submissive',
    parts: [
      { category: 'power-dynamics', side: 'submissive' },
      { category: 'cnc-scenarios', side: 'submissive' },
    ],
  },
  { key: 'switch', label: 'Switch', parts: [] },
  {
    key: 'top',
    label: 'Top',
    parts: [
      { category: 'penetration', side: 'giving' },
      { category: 'anal-play', side: 'giving' },
    ],
  },
  {
    key: 'bottom',
    label: 'Bottom',
    parts: [
      { category: 'penetration', side: 'receiving' },
      { category: 'anal-play', side: 'receiving' },
    ],
  },
  {
    key: 'sadist',
    label: 'Sadist',
    parts: [
      { category: 'pain-intensity', side: 'giving' },
      { category: 'impact-play', side: 'giving' },
    ],
  },
  {
    key: 'masochist',
    label: 'Masochist',
    parts: [
      { category: 'pain-intensity', side: 'receiving' },
      { category: 'impact-play', side: 'receiving' },
    ],
  },
  { key: 'rigger', label: 'Rigger', parts: [{ category: 'bondage-restraints', side: 'giving' }] },
  {
    key: 'rope_bunny',
    label: 'Rope bunny',
    parts: [{ category: 'bondage-restraints', side: 'receiving' }],
  },
  // voyeur-exhib is a self/partner axis: "on me" = being watched.
  {
    key: 'exhibitionist',
    label: 'Exhibitionist',
    parts: [{ category: 'voyeur-exhib', side: 'self' }],
  },
  { key: 'voyeur', label: 'Voyeur', parts: [{ category: 'voyeur-exhib', side: 'partner' }] },
  {
    key: 'tease',
    label: 'Tease',
    parts: [
      { category: 'sensation-tease', side: 'giving' },
      { category: 'orgasm-control', side: 'giving' },
    ],
  },
  {
    key: 'non_monogamist',
    label: 'Non-monogamist',
    parts: [{ category: 'group-social', side: null }],
  },
  { key: 'roleplayer', label: 'Roleplayer', parts: [{ category: 'roleplay-fantasy', side: null }] },
  {
    key: 'fetishist',
    label: 'Fetishist',
    parts: [
      { category: 'materials-fetish', side: null },
      { category: 'clothing-gear', side: null },
      { category: 'fluids-mess', side: null },
    ],
  },
  { key: 'romantic', label: 'Romantic', parts: [{ category: 'affection-romance', side: null }] },
  { key: 'adventurer', label: 'Adventurer', parts: [] },
];

/** Pairs where one person's role meets the other's, for the role-fit view. */
export const COMPLEMENTARY_ROLES: readonly (readonly [string, string])[] = [
  ['dominant', 'submissive'],
  ['top', 'bottom'],
  ['sadist', 'masochist'],
  ['rigger', 'rope_bunny'],
  ['exhibitionist', 'voyeur'],
];

/** 0-100 per archetype key. */
export function archetypeScores(
  rows: ScoredRow[],
  categories: KinkCategory[],
  itemsByCategory: Map<string, KinkItem[]>,
): Map<string, number> {
  const best = new Map<string, number>(); // `${item}:${side}` and `${item}:*`
  for (const r of rows) {
    const w = RATING_WEIGHT[r.rating];
    for (const k of [`${r.item_slug}:${r.side}`, `${r.item_slug}:*`])
      best.set(k, Math.max(best.get(k) ?? 0, w));
  }
  const bySlug = new Map(categories.map((c) => [c.slug, c]));
  const out = new Map<string, number>();
  for (const a of ARCHETYPES) {
    let sum = 0;
    let n = 0;
    for (const p of a.parts) {
      const cat = bySlug.get(p.category);
      for (const it of (cat && itemsByCategory.get(cat.id)) ?? []) {
        sum += best.get(`${it.slug}:${p.side ?? '*'}`) ?? 0;
        n++;
      }
    }
    if (a.parts.length) out.set(a.key, n ? Math.round((sum / n) * 100) : 0);
  }
  // Switch: high only when both sides are high (geometric mean).
  out.set(
    'switch',
    Math.round(Math.sqrt((out.get('dominant') ?? 0) * (out.get('submissive') ?? 0))),
  );
  // Adventurer: share of categories with anything positive or curious in them.
  const touched = new Set(rows.filter((r) => isPositive(r.rating)).map((r) => r.category_slug));
  out.set(
    'adventurer',
    categories.length ? Math.round((touched.size / categories.length) * 100) : 0,
  );
  return out;
}
