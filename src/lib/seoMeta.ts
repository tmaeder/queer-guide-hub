import { ADULT_DEPARTMENTS, DEPARTMENT_LABELS } from './marketplaceTaxonomy';
import { cleanTitle } from '../utils/htmlDecode';

// Shared by the edge and the app so JavaScript rendering keeps the search metadata.
export const HUB_META = {
  '/venues': {
    title: 'LGBTQ+ Venues — Bars, Cafés, Safe Spaces | Queer Guide',
    description:
      'Discover queer-friendly bars, cafés, and safe spaces curated by the LGBTQ+ community worldwide.',
  },
  '/events': {
    title: 'LGBTQ+ Events Near You | Queer Guide',
    description:
      'Find Pride events, queer parties, drag shows, panels and meet-ups happening near you and globally.',
  },
  '/marketplace': {
    title: 'LGBTQ+ Marketplace — Books, Fashion, Gifts | Queer Guide',
    description:
      'Shop books, fashion, art and gifts for the LGBTQ+ community. Queer-owned brands are labelled where we have verified ownership.',
  },
  '/hotels': {
    title: 'LGBTQ+ Friendly Hotels & Stays | Queer Guide',
    description:
      'Welcoming, queer-friendly hotels and accommodations for safer travel — vetted by the community.',
  },
  '/personalities': {
    title: 'Queer Personalities — People Who Shaped Us | Queer Guide',
    description:
      'Notable LGBTQ+ figures past and present — activists, artists, writers, scientists, and athletes.',
  },
  '/news': {
    title: 'LGBTQ+ News — Curated Daily | Queer Guide',
    description:
      'A daily, ad-free feed of LGBTQ+ news from trusted outlets, deduplicated and tagged by topic.',
  },
  '/organizations': {
    title: 'LGBTQ+ Organizations and Support Groups | Queer Guide',
    description:
      'A directory of LGBTQ+ support organizations, advocacy groups, publishers and sellers, searchable by role and country.',
  },
  '/spots': {
    title: 'Queer Places and Organizations | Queer Guide',
    description:
      'Queer places and organizations in one directory: bars, saunas, community centres, support groups, advocacy and shops.',
  },
};

export function marketplaceBrandDescription(
  name: string,
  story: string | null | undefined,
  count: number,
): string {
  const text =
    cleanTitle(story ?? '') ||
    `${count > 0 ? `${count} products` : 'Products'} from ${name} in the Queer Guide marketplace.`;
  if (text.length <= 155) return text;
  return (
    text
      .slice(0, 154)
      .replace(/\s+\S*$/, '')
      .trimEnd() + '…'
  );
}

// Same public departments as the signed-out marketplace; adult sections stay opt-in.
export const MARKETPLACE_DEPARTMENT_META: Record<string, { title: string; description: string }> =
  Object.fromEntries(
    Object.entries(DEPARTMENT_LABELS)
      .filter(([slug]) => slug !== 'other' && !ADULT_DEPARTMENTS.has(slug))
      .map(([slug, label]) => [
        `/marketplace/category/${slug}`,
        {
          title: `${label} — LGBTQ+ Marketplace | Queer Guide`,
          description: `Browse ${label.toLowerCase()} for the LGBTQ+ community. Compare products and visit the original sellers on Queer Guide.`,
        },
      ]),
  );

export const INDEXABLE_LISTING_RATINGS = ['sfw', 'suggestive'] as const;

export function listingIndexable(row: {
  content_rating?: unknown;
  images?: unknown;
  price?: unknown;
}): boolean {
  return (
    (INDEXABLE_LISTING_RATINGS as readonly unknown[]).includes(row.content_rating) &&
    Array.isArray(row.images) &&
    row.images.length > 0 &&
    typeof row.price === 'number' &&
    Number.isFinite(row.price)
  );
}

export const PUBLIC_CONTENT_LINKS = [
  { href: '/travel', label: 'Plan safer queer travel', labelKey: 'header.nav.travel' },
  { href: '/news', label: 'Read curated LGBTQ+ news', labelKey: 'header.nav.news' },
  {
    href: '/personalities',
    label: 'Discover LGBTQ+ people and biographies',
    labelKey: 'knowledge.personalities',
  },
  {
    href: '/marketplace',
    label: 'Shop the LGBTQ+ marketplace',
    labelKey: 'header.nav.marketplace',
  },
] as const;

export function marketplaceDepartmentLink(
  department: string | null | undefined,
): { href: string; label: string } | null {
  const slug = department?.trim().toLowerCase();
  const href = `/marketplace/category/${slug}`;
  return slug && MARKETPLACE_DEPARTMENT_META[href]
    ? { href, label: DEPARTMENT_LABELS[slug] }
    : null;
}
