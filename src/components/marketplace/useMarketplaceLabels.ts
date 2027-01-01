import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ATTRIBUTE_KIND_LABELS,
  departmentLabel,
  fineLabel,
  groupLabel,
  type MarketplaceAttributeKind,
} from '@/lib/marketplaceTaxonomy';
import {
  offerCtaLabel,
  offerKindLabel,
  offerNote,
  type ListingOfferKind,
} from '@/lib/marketplaceListingKind';
import { COMMUNITY_OWNED_OPTIONS } from './marketplaceFilterOptions';

const OWNERSHIP = new Map(COMMUNITY_OWNED_OPTIONS.map((o) => [o.value, o.label]));

/** Whether an ownership tag has a reader-facing label. */
export const isOwnershipTag = (value: string) => OWNERSHIP.has(value);

const PRICE_WORDS: Record<string, string> = {
  'Price varies': 'varies',
  Free: 'free',
  from: 'from',
  negotiable: 'negotiable',
};

/**
 * Reader-facing names for marketplace vocabulary, in the reader's language.
 *
 * English department names stay with the managed vocabulary, which an admin can
 * rename without a deploy. Other languages use the locale files, and fall back
 * to the managed name for a department the files do not know.
 */
export function useMarketplaceLabels() {
  const { t, i18n } = useTranslation();
  const english = (i18n?.language ?? 'en').startsWith('en');
  return useMemo(
    () => ({
      english,
      t: (key: string, fallback: string, vars?: Record<string, string>): string =>
        t(key, { defaultValue: fallback, ...vars }),
      ownership: (value: string) =>
        t(`marketplace.ownedBy.${value}`, { defaultValue: OWNERSHIP.get(value) ?? value }),
      department: (slug: string | null | undefined) =>
        english || !slug
          ? departmentLabel(slug)
          : t(`marketplace.departments.${slug}`, { defaultValue: departmentLabel(slug) }),
      group: (slug: string) =>
        english
          ? groupLabel(slug)
          : t(`marketplace.groups.${slug}`, { defaultValue: groupLabel(slug) }),
      fine: (slug: string) =>
        english
          ? fineLabel(slug)
          : t(`marketplace.fine.${slug}`, { defaultValue: fineLabel(slug) }),
      /** What a service-type listing is ("Ticket or booking"); null for a product. */
      offerKind: (kind: ListingOfferKind) => {
        const label = offerKindLabel(kind);
        return label && t(`marketplace.offer.kind.${kind}`, { defaultValue: label });
      },
      offerCta: (kind: ListingOfferKind, seller: string): string =>
        t(`marketplace.offer.cta.${kind}`, { seller, defaultValue: offerCtaLabel(kind, seller) }),
      offerNote: (kind: ListingOfferKind, seller: string) => {
        const note = offerNote(kind, seller);
        return note && t(`marketplace.offer.note.${kind}`, { seller, defaultValue: note });
      },
      /** The words `formatListingPrice` mixes with amounts; an amount passes through. */
      price: (text: string) =>
        PRICE_WORDS[text]
          ? t(`marketplace.priceWords.${PRICE_WORDS[text]}`, { defaultValue: text })
          : text,
      kind: (kind: MarketplaceAttributeKind) =>
        t(`marketplace.kinds.${kind}`, { defaultValue: ATTRIBUTE_KIND_LABELS[kind] }),
      /** A label inside an English sentence is lowercase; other languages keep their own case. */
      inline: (label: string) => (english ? label.toLowerCase() : label),
      /** Occasion and vibe chips; `name` is the managed name of the tag. */
      tag: (slug: string, name: string) =>
        english ? name : t(`marketplace.tagNames.${slug}`, { defaultValue: name }),
      listingCount: (count: number) =>
        t('marketplace.listingCount', {
          count,
          n: count.toLocaleString(),
          defaultValue_one: '{{n}} listing',
          defaultValue_other: '{{n}} listings',
          defaultValue: count === 1 ? '{{n}} listing' : '{{n}} listings',
        }),
    }),
    [t, english],
  );
}
