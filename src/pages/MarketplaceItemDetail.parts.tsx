import { lazy, Suspense, useEffect } from 'react';
import { marketplaceBeacon } from '@/lib/affiliate/marketplace';
import { EntitySocialLinks } from '@/components/entity/EntitySocialLinks';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ReportButton } from '@/components/moderation/ReportButton';
import { AdminEditButton } from '@/components/admin/AdminEditButton';
import { Editable } from '@/components/admin/inline/Editable';
import type { Database } from '@/integrations/supabase/types';
import {
  formatListingPrice,
  getOutboundLink,
  linkHealthState,
  sourceProvenanceLine,
  trustPillsFor,
} from '@/components/marketplace/marketplaceHelpers';
import {
  attributeKindOfSlug,
  departmentLabel,
  type MarketplaceAttributeKind,
} from '@/lib/marketplaceTaxonomy';
import {
  isOwnershipTag,
  useMarketplaceLabels,
} from '@/components/marketplace/useMarketplaceLabels';
import { TagChipRow } from '@/components/tags/TagChipRow';
import { FactGrid } from '@/components/transit/FactGrid';
import { SingleSection } from '@/components/transit/SinglePage';
import { SidebarCard } from '@/components/transit/SidebarCard';
import { StationRing } from '@/components/transit/StationRing';
import { StatLine } from '@/components/transit/StatLine';
import type { ListingTag } from '@/hooks/usePageFetchers';
import { AffiliateDisclosure } from '@/components/marketplace/AffiliateDisclosure';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { contactEmail } from '@/lib/entityContact';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { languageDisplayName } from '@/lib/languageDisplayName';
import {
  descriptionRemainder,
  hidesStockState,
  isbnFromUrl,
  listingOfferKind,
  makerDiffersFromSeller,
  sameLabel,
  sellerNameOf,
} from '@/lib/marketplaceListingKind';
import { DescriptionText } from '@/components/content/DescriptionText';
import { descriptionContent } from '@/lib/descriptionText';

// Lazy: keeps the recharts chunk off the item-detail load (chart renders null for <2 price points)
const MarketplacePriceHistory = lazy(() =>
  import('@/components/marketplace/MarketplacePriceHistory').then((m) => ({
    default: m.MarketplacePriceHistory,
  })),
);

export type MarketplaceListing = Database['public']['Tables']['marketplace_listings']['Row'];
export type MarketplaceReview = Database['public']['Tables']['marketplace_reviews']['Row'] & {
  profiles: { display_name: string; avatar_url: string | null } | null;
};

function humanize(value: string) {
  return value.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * A rating as five station rings — filled ink for earned, open for not.
 *
 * This page carries TransitIcon, so lucide `Star` had to go and there is no
 * star in the transit set. A ring row is not a workaround: `StationRing`
 * already means "stops passed / stops ahead", which is exactly what a rating
 * out of five is. The numeric value stays visible beside it, because the rings
 * are a picture of a number and a picture is not a fact.
 */
export function RatingRings({ value, size = 5 }: { value: number; size?: number }) {
  const filled = Math.round(value);
  return (
    <span className="inline-flex items-center gap-1" aria-hidden="true">
      {Array.from({ length: size }).map((_, i) => (
        <StationRing key={i} state={i < filled ? 'done' : 'open'} />
      ))}
    </span>
  );
}

/** Squared trust chip. Replaces the `rounded-full` pill on a zero-radius page. */
function TrustChip({ label, title }: { label: string; title: string }) {
  return (
    <span
      title={title}
      className="inline-flex items-center bg-muted rounded-element px-2 py-0.5 text-2xs font-bold uppercase tracking-label"
    >
      {label}
    </span>
  );
}

/**
 * What our last link check said, worded for the buyer. `ok` and `unknown`
 * render nothing: an unchecked link is not a warning, and saying "verified"
 * for one we never checked would be a claim we cannot back.
 */
export function LinkHealthNote({
  state,
  checkedAt,
  hasContact = false,
}: {
  state: ReturnType<typeof linkHealthState>;
  checkedAt?: string | null;
  hasContact?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const date = checkedAt
    ? new Date(checkedAt).toLocaleDateString(i18n?.language, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : null;
  if (state === 'broken') {
    return (
      <p role="note" className="bg-muted rounded-element p-2 text-13">
        {date
          ? t(
              'marketplace.detail.linkBrokenOn',
              'This shop link failed our last check ({{date}}). The page may be gone.',
              { date },
            )
          : t(
              'marketplace.detail.linkBroken',
              'This shop link failed our last check. The page may be gone.',
            )}
        {hasContact &&
          ` ${t('marketplace.detail.linkBrokenContact', 'Try the contact options below.')}`}
      </p>
    );
  }
  if (state === 'stale') {
    return (
      <p role="note" className="text-13 text-muted-foreground">
        {date
          ? t(
              'marketplace.detail.linkStaleOn',
              'Link last verified {{date}}. The price or page may have changed.',
              { date },
            )
          : t(
              'marketplace.detail.linkStale',
              'Link not verified recently. The price or page may have changed.',
            )}
      </p>
    );
  }
  return null;
}

interface BuyBoxProps {
  listing: MarketplaceListing;
  compact?: boolean;
  /** Curated brand name, so the CTA says "Shop TomboyX", not "Shop tomboyx". */
  curatedName?: string | null;
}

/**
 * The commerce rail: price, trust, and every way to reach the seller.
 *
 * Lives in `SinglePage`'s `rail`, which collapses BELOW the body on mobile — so
 * the primary CTA is ALSO rendered in the masthead `action` slot by the page.
 * Without that a phone reader would meet the buy affordance under the reviews.
 * The duplication is deliberate and is the reason this component takes
 * `compact`.
 *
 * There is no cart. The design mock shows "Add to cart"; this marketplace is
 * affiliate-linked and every purchase completes on the seller's own site, so
 * the verb names the destination ("Shop Otherwild") rather than promising a
 * basket that does not exist.
 */
export function MarketplaceBuyBox({ listing, compact = false, curatedName }: BuyBoxProps) {
  const price = formatListingPrice(listing);
  const outbound = getOutboundLink(listing, 'marketplace_detail');

  // One CTR impression per detail view (kind=impression pairs with the /go click).
  useEffect(() => {
    if (!compact && outbound?.isAffiliate) marketplaceBeacon(listing.id, 'marketplace_detail');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing.id, compact]);

  const { t } = useTranslation();
  const labels = useMarketplaceLabels();
  // The CTA names the SELLER the link goes to, never the maker: a book's
  // `brand` is its authors, and "Take me to <authors>" landed on a bookshop.
  const seller = sellerNameOf(listing, curatedName);
  const kind = listingOfferKind(listing);
  const ctaLabel = seller
    ? labels.offerCta(kind, seller)
    : outbound?.isAffiliate
      ? t('marketplace.product.shopNow', 'Shop now')
      : t('marketplace.product.visitWebsite', 'Visit website');
  const note = seller ? labels.offerNote(kind, seller) : null;
  const pills = trustPillsFor(listing);
  const linkState = linkHealthState(listing);

  const cta = outbound ? (
    <Button variant="accent" className="w-full" asChild>
      <a
        href={outbound.url}
        target="_blank"
        rel={outbound.rel}
        data-affiliate={outbound.isAffiliate ? 'true' : undefined}
      >
        {ctaLabel}
        <span aria-hidden="true"> ↗</span>
        <span className="sr-only">
          {t('marketplace.opensSellerSite', '(opens the seller site in a new tab)')}
        </span>
      </a>
    </Button>
  ) : null;

  // The phone copy of the buy box. It sits above the gallery, so it carries the
  // context a buyer needs AT the button — who sells it, whether the link still
  // works, and that it is an affiliate link — instead of leaving all three to
  // the full rail, which reflows under the description and recommendations.
  if (compact) {
    if (!cta) return null;
    return (
      <div data-testid="buybox-compact" className="flex flex-col gap-2">
        {cta}
        {seller && (
          <p className="text-13 text-muted-foreground">
            {t('marketplace.detail.soldByCheckout', 'Sold by {{seller}}. You pay on their site.', {
              seller,
            })}
          </p>
        )}
        <LinkHealthNote state={linkState} checkedAt={listing.link_checked_at} />
        {outbound?.isAffiliate && <AffiliateDisclosure compact />}
      </div>
    );
  }

  return (
    <SidebarCard
      eyebrow={labels.offerKind(kind) ?? t('marketplace.product.buy', 'Buy')}
      className="rounded-panel bg-card p-6 text-card-foreground md:p-8"
    >
      <div className="flex flex-col gap-4">
        <div>
          <div className="flex items-baseline gap-2">
            {price.modifier && (
              <span className="text-2xs uppercase tracking-label text-muted-foreground">
                {labels.price(price.modifier)}
              </span>
            )}
            <span className="font-sans text-title font-semibold leading-tight tabular-nums">
              {labels.price(price.primary)}
            </span>
          </div>
          {price.secondary && (
            <p className="mt-1 text-13 text-muted-foreground tabular-nums">{price.secondary}</p>
          )}
        </div>

        {pills.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {pills.map((p) => (
              <TrustChip
                key={p.key}
                label={t(`marketplace.trust.${p.key}`, { defaultValue: p.label })}
                title={t(`marketplace.trust.${p.key}Title`, { defaultValue: p.title })}
              />
            ))}
          </div>
        )}

        <LinkHealthNote
          state={linkState}
          checkedAt={listing.link_checked_at}
          hasContact={Boolean(
            contactEmail(listing.contact_email) ||
            listing.contact_phone ||
            (!outbound && listing.website),
          )}
        />

        {note && <p className="text-13 text-muted-foreground">{note}</p>}

        <div className="flex flex-col gap-2">
          {cta}
          {contactEmail(listing.contact_email) && (
            <Button variant="outline" className="w-full" asChild>
              <a href={`mailto:${contactEmail(listing.contact_email)}`}>
                {t('marketplace.product.sendEmail', 'Send email')}
              </a>
            </Button>
          )}
          {listing.contact_phone && (
            <Button variant="outline" className="w-full" asChild>
              <a href={`tel:${listing.contact_phone}`}>
                {t('marketplace.product.call', 'Call {{phone}}', { phone: listing.contact_phone })}
              </a>
            </Button>
          )}
          {!outbound && listing.website && (
            <Button variant="outline" className="w-full" asChild>
              <a href={listing.website} target="_blank" rel="noopener noreferrer">
                {t('marketplace.product.visitWebsite', 'Visit website')}
              </a>
            </Button>
          )}
          <EntitySocialLinks links={listing.social_media} size="sm" />
        </div>

        {listing.shipping_available && (
          <p className="bg-muted rounded-element p-2 text-13">
            {t('marketplace.product.shippingAvailable', 'Shipping available')}
          </p>
        )}

        {outbound?.isAffiliate && <AffiliateDisclosure compact />}
      </div>
    </SidebarCard>
  );
}

/**
 * Module 15 — the rail stat line.
 *
 * Its own rule is that a count belongs here only if it changes what the reader
 * DOES, so `views_count` is deliberately absent: it is vanity, and the review
 * count is already stated beside the rating. What survives is the two numbers a
 * buyer acts on — how much else this maker has, and when we last checked the
 * link still went somewhere.
 */
export function ProductStats({ listing }: { listing: MarketplaceListing }) {
  const { t, i18n } = useTranslation();
  return (
    <StatLine
      className="rounded-panel bg-card p-6 text-card-foreground"
      stats={[
        // "More from this maker" is gone. Its number came from a sibling query
        // capped at 24 rows, so a maker with 452 listings read "24" — a count
        // that was wrong for every large maker. The maker block links to the
        // whole catalogue instead, and the maker page states the real count.
        {
          label: t('marketplace.product.lastChecked', 'Last checked'),
          value: listing.link_checked_at
            ? new Date(listing.link_checked_at).toLocaleDateString(i18n?.language, {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : null,
        },
      ]}
    />
  );
}

/** marketplace_listings.billing_interval in words; null when unset or unknown. */
export function billingIntervalLabel(
  interval: string | null | undefined,
  t: TFunction,
): string | null {
  switch (interval) {
    case 'one_time':
      return t('marketplace.detail.billingOneTime', 'One-time payment');
    case 'week':
      return t('marketplace.detail.billingWeek', 'Billed weekly');
    case 'month':
      return t('marketplace.detail.billingMonth', 'Billed monthly');
    case 'year':
      return t('marketplace.detail.billingYear', 'Billed yearly');
    default:
      return null;
  }
}

/** Module 01 — the fact strip. */
export function ProductFacts({
  listing,
  curatedName,
  colorsShownAsVariants = false,
}: {
  listing: MarketplaceListing;
  curatedName?: string | null;
  /** The offered-variants block already lists the colours, so the fact strip
   *  does not state them a second time. */
  colorsShownAsVariants?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const labels = useMarketplaceLabels();
  const kind = listingOfferKind(listing);
  const seller = sellerNameOf(listing, curatedName);
  // The maker as the feed credits it, only where it is NOT the seller (when it
  // is, the eyebrow and the buy button already say it). On books this is the
  // author line the CTA used to borrow.
  const maker = makerDiffersFromSeller(listing.brand, seller)
    ? displayBrandOf(listing, curatedName)
    : null;
  const isbn =
    listing.department === 'books_art'
      ? (isbnFromUrl(listing.website) ?? isbnFromUrl(listing.external_url))
      : null;
  const dept =
    listing.department && listing.department !== 'other'
      ? labels.department(listing.department)
      : null;
  const subcat = !listing.subcategory
    ? null
    : labels.english
      ? humanize(listing.subcategory)
      : t(`marketplace.groups.${listing.subcategory.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`, {
          defaultValue: humanize(listing.subcategory),
        });
  const availability =
    listing.in_stock === true
      ? t('marketplace.inStock', 'In stock')
      : listing.in_stock === false
        ? t('marketplace.outOfStock', 'Out of stock')
        : listing.availability && listing.availability !== 'unknown'
          ? t(`marketplace.availability.${listing.availability}`, {
              defaultValue: humanize(listing.availability),
            })
          : null;
  const isAdult = listing.content_rating === 'adult' || listing.content_rating === 'explicit';

  // WHY THIS TYPE'S STACK IS PART-RENDERED (singleModules.ts declares
  // required [1, 9, 15, 8], conditional [11, 12, 4]):
  //   01 fact strip   — here.
  //   08 nested entity— BrandStoryBlock, which falls back to a NestedEntityCard
  //                     so the maker appears on every listing with an approved
  //                     brand, not only those with a story.
  //   12 history      — MarketplacePriceHistory below.
  //   15 stat line    — ProductStats above, in the rail.
  //   09 variants     — VariantAvailability (page body), fed by
  //                     marketplace_listing_variants since the 2026-08
  //                     finer-categorisation program. Still self-hiding when a
  //                     listing has no variant rows (rule 2).
  //   11 vouches      — deliberately not rendered. Vouches takes a Roster of
  //                     PEOPLE; marketplace reviews are rated prose, so routing
  //                     them through it would drop the rating and the text.
  // Colour/material come from the structured attributes jsonb the variant
  // backfill maintains; absent keys simply render no row.
  const attrs = (listing.attributes ?? {}) as { color?: string[]; material?: string[] };
  const colorFact =
    !colorsShownAsVariants && Array.isArray(attrs.color) && attrs.color.length > 0
      ? attrs.color.map((c) => labels.tag(`color-${c}`, humanize(c))).join(', ')
      : null;
  const materialFact =
    Array.isArray(attrs.material) && attrs.material.length > 0
      ? attrs.material.map((m) => labels.tag(`mat-${m}`, humanize(m))).join(', ')
      : null;
  // Only facts the page does not already state. Measured on /marketplace/
  // raider-lithium-5481c0cd, five of the strip's cells repeated something on
  // screen: Brand (the eyebrow and the maker block), Category "Underwear"
  // beside Department "Underwear", Availability (the masthead's In stock
  // chip) and Listed (the rail's provenance line, which also says when it was
  // last checked). On a phone that was five stacked rows of repetition between
  // the photo and the description.
  //
  // Availability stays when the chip is ABSENT: the masthead only shows a chip
  // for a definite `in_stock`, so a feed-only `availability` string (e.g.
  // "preorder") has nowhere else to appear.
  const facts = [
    {
      label:
        listing.department === 'books_art'
          ? t('marketplace.product.by', 'By')
          : t('marketplace.product.brand', 'Brand'),
      value: maker,
    },
    { label: t('marketplace.product.soldBy', 'Sold by'), value: maker ? seller : null },
    { label: t('marketplace.product.type', 'Type'), value: labels.offerKind(kind) },
    // Department is not repeated here: the eyebrow above the title states it.
    {
      // Feed subcategories under Services are the shop's own shelf name
      // ("Apparel and Accessories" on a zip-fitting service) — not a type.
      label: t('marketplace.sheet.category', 'Category'),
      value: kind === 'product' && subcat && !sameLabel(subcat, dept) ? subcat : null,
    },
    { label: 'ISBN', value: isbn },
    // Editor-entered book facts; NULL by default, so absent rows render nothing.
    { label: t('marketplace.detail.bookFormat', 'Format'), value: listing.book_format },
    {
      label: t('marketplace.detail.bookLanguage', 'Language'),
      value: listing.book_language
        ? languageDisplayName(listing.book_language, i18n.language || 'en')
        : null,
    },
    { label: t('marketplace.detail.publisher', 'Publisher'), value: listing.publisher },
    // Editor-entered service facts (tickets, memberships, donations); NULL by default.
    {
      label: t('marketplace.detail.eventDate', 'Event date'),
      value: listing.event_date
        ? new Intl.DateTimeFormat(i18n.language || 'en', { dateStyle: 'medium' }).format(
            new Date(listing.event_date),
          )
        : null,
    },
    {
      label: t('marketplace.detail.billing', 'Billing'),
      value: billingIntervalLabel(listing.billing_interval, t),
    },
    { label: t('marketplace.detail.recipient', 'Donation goes to'), value: listing.recipient },
    { label: labels.kind('color'), value: colorFact },
    { label: labels.kind('material'), value: materialFact },
    {
      label: t('marketplace.product.availability', 'Availability'),
      value: listing.in_stock == null && !hidesStockState(kind) ? availability : null,
    },
    { label: t('marketplace.product.shipsFrom', 'Ships from'), value: listing.location },
    ...(isAdult
      ? [
          {
            label: t('marketplace.product.content', 'Content'),
            value: <Badge variant="outline">{t('marketplace.product.adult', 'Adult')}</Badge>,
          },
        ]
      : []),
  ];

  return (
    <FactGrid
      facts={facts}
      variant="strip"
      className="rounded-panel bg-card p-6 text-card-foreground md:p-8"
    />
  );
}

const ATTRIBUTE_ORDER: MarketplaceAttributeKind[] = [
  'size',
  'color',
  'material',
  'genre',
  'fit',
  'occasion',
  'vibe',
];

/**
 * Spine slot S4 — the tag array.
 *
 * Its rule is "one unstyled array, equal weight, never truncated", so these are
 * grouped runs of the SHARED TagChip (via TagChipRow — same chip DNA as venues
 * and events, real middle-clickable links, focus rings). Two scopes:
 * ATTRIBUTE chips are filter-scoped — "cotton" on a product means "more cotton
 * products", so they link into filtered /marketplace browse (the `to` override,
 * which also suppresses the glossary hover). CONCEPT chips are glossary-scoped
 * and link to /tags/:slug with the hover preview. Kind derives from the slug
 * PREFIX — `category` is glossary text since the tag-category consolidation
 * and grouped nothing (the old component silently dumped every chip in
 * "other" on prod).
 */
export function ProductTags({
  tags,
  department,
}: {
  tags: ListingTag[];
  department?: string | null;
}) {
  const { t: tr } = useTranslation();
  const labels = useMarketplaceLabels();
  if (!tags.length) return null;

  const kindOf = (t: ListingTag) => attributeKindOfSlug(t.slug);
  const grouped = ATTRIBUTE_ORDER.map((kind) => ({
    kind,
    label: labels.kind(kind),
    items: tags.filter((t) => kindOf(t) === kind),
  })).filter((g) => g.items.length > 0);
  const concepts = tags.filter((t) => kindOf(t) === null);

  const filterHref = (slug: string) =>
    `/marketplace?tags=${encodeURIComponent(slug)}${department ? `&dept=${encodeURIComponent(department)}` : ''}`;

  // Attribute chips are DISCOVERY links into filtered browse, not options of
  // this listing — the offered sizes and colours are stated above, as plain
  // facts. Read as two lists of sizes, a "M" chip here looked like a size you
  // could pick and opened a search instead. So the group says where it goes.
  return (
    <div className="flex flex-col gap-4 rounded-panel bg-card p-6 text-card-foreground md:p-8">
      {grouped.length > 0 && (
        <p className="text-13 text-muted-foreground">
          {tr(
            'marketplace.product.browseSimilar',
            'Browse similar items. These links open marketplace search.',
          )}
        </p>
      )}
      {grouped.map((g) => (
        <div key={g.kind} role="group" aria-labelledby={`browse-${g.kind}`}>
          <p
            id={`browse-${g.kind}`}
            className="mb-2 text-2xs font-bold uppercase tracking-label text-muted-foreground"
          >
            {tr('marketplace.product.otherBy', 'Other items by {{name}}', {
              name: labels.inline(g.label),
            })}
          </p>
          <TagChipRow
            tags={g.items.map((t) => ({
              tag: t.slug,
              name: labels.tag(t.slug, t.name),
              to: filterHref(t.slug),
            }))}
            max={Infinity}
          />
        </div>
      ))}
      {concepts.length > 0 && (
        <TagChipRow tags={concepts.map((t) => ({ tag: t.slug, name: t.name }))} max={Infinity} />
      )}
    </div>
  );
}

export function CommunityTags({ listing }: { listing: MarketplaceListing }) {
  const labels = useMarketplaceLabels();
  const tags = (listing.community_owned_tags ?? []).filter(isOwnershipTag);
  if (tags.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2 rounded-panel bg-card p-6 text-card-foreground">
      {tags.map((t) => (
        <Badge key={t} variant="soft">
          {labels.ownership(t)}
        </Badge>
      ))}
    </div>
  );
}

interface ContentProps {
  listing: MarketplaceListing;
  /** The opening the masthead lead already shows, so it is not repeated. */
  opening?: string;
  reviews: MarketplaceReview[];
  onContentUpdated?: () => void;
}

/** Body sections: the description, shipping detail, price history, reviews. */
export function MarketplaceContent({
  listing,
  reviews,
  onContentUpdated,
  opening = '',
}: ContentProps) {
  const { t, i18n } = useTranslation();
  const provenance =
    listing.source_type === 'user_submission'
      ? t('marketplace.product.communitySubmission', 'Community submission')
      : sourceProvenanceLine(listing);
  // The masthead lead shows the description's opening. When that WAS the whole
  // description, this section repeated it word for word.
  // Formatted HTML is never split: it is shown whole and has no lead.
  const content = descriptionContent(listing.description);
  const body =
    content.kind === 'html' ? listing.description : descriptionRemainder(content.text, opening);

  return (
    <>
      {listing.description && body && (
        <SingleSection
          variant="product"
          id="listing-details"
          title={t('marketplace.product.about', 'About this listing')}
          className="rounded-panel bg-card p-6 text-card-foreground md:p-8"
          note={provenance ?? undefined}
        >
          <Editable
            contentType="marketplace_listings"
            recordId={listing.id}
            field="description"
            value={listing.description}
            onSaved={onContentUpdated}
            fieldOverride={{ type: 'textarea' }}
            as="div"
          >
            <DescriptionText text={body} className="max-w-reading text-body-lg leading-relaxed" />
          </Editable>
        </SingleSection>
      )}

      {listing.shipping_available && listing.shipping_info && (
        <SingleSection
          variant="product"
          id="listing-shipping"
          title={t('marketplace.shipping', 'Shipping')}
          className="rounded-panel bg-card p-6 text-card-foreground md:p-8"
        >
          <p className="max-w-reading leading-relaxed text-muted-foreground">
            {listing.shipping_info}
          </p>
        </SingleSection>
      )}

      <Suspense fallback={null}>
        <MarketplacePriceHistory listingId={listing.id} currency={listing.currency} />
      </Suspense>

      {/* Self-hiding, like every other module on this page. There is no way to
          write a review from here, so "Reviews (0) / No reviews yet." was a
          heading and a sentence on nearly every listing that the reader could
          do nothing with. The aggregate rating still shows beside the price
          when reviews exist. */}
      {reviews.length > 0 && (
        <SingleSection
          variant="product"
          title={t('marketplace.product.reviews', 'Reviews ({{n}})', { n: reviews.length })}
          className="rounded-panel bg-card p-6 text-card-foreground md:p-8"
        >
          <ul className="m-0 list-none bg-muted rounded-element p-0">
            {reviews.slice(0, 5).map((review) => (
              <li
                key={review.id}
                className="border-b border-border-hairline px-4 py-4 last:border-b-0"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <span className="text-15 font-bold">
                      {review.profiles?.display_name ||
                        t('marketplace.product.anonymous', 'Anonymous')}
                    </span>
                    <RatingRings value={review.rating} />
                    <span className="sr-only">
                      {t('marketplace.product.rating', '{{n}} out of 5', { n: review.rating })}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {review.purchase_verified && (
                      <Badge variant="outline">
                        {t('marketplace.product.verified', 'Verified')}
                      </Badge>
                    )}
                    <time
                      dateTime={review.created_at}
                      className="text-13 tabular-nums text-muted-foreground"
                    >
                      {new Date(review.created_at).toLocaleDateString(i18n?.language)}
                    </time>
                  </div>
                </div>
                {review.title && <p className="mt-2 text-15 font-bold">{review.title}</p>}
                {review.content && (
                  <p className="mt-1 text-15 leading-relaxed text-muted-foreground">
                    {review.content}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </SingleSection>
      )}
    </>
  );
}

/** Moderation controls, parked at the foot of the rail. */
export function ProductAdminRow({
  listing,
  onSaved,
}: {
  listing: MarketplaceListing;
  onSaved?: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <ReportButton
        contentType="marketplace_listings"
        contentId={listing.id}
        contentName={listing.title}
      />
      <AdminEditButton
        contentType="marketplace_listings"
        contentId={listing.id}
        contentName={listing.title}
        currentData={listing as Record<string, unknown>}
        onSaved={onSaved ?? (() => window.location.reload())}
        exportable
      />
    </div>
  );
}

/**
 * `marketplace_listings.brand` is SOURCE data — whatever the merchant feed
 * called itself, so "tomboyx", "OXBALLS", "CELLBLOCK 13", "Forttroff".
 * `marketplace_brands.display_name` is CURATED — "TomboyX", "Oxballs",
 * "CellBlock 13", "Fort Troff". Prefer the curated name wherever we have one.
 *
 * Fixed in the display layer, NOT the data, because
 * `commit_marketplace_staging_item` writes `brand = coalesce(v_brand, brand)`
 * on every re-sync — the marketplace ingest runs daily at 04:00, so
 * normalising the column would revert within a day. Measured 2026-08-15:
 * 1,251 active listings across 7 brands disagree, 1,204 of them by case alone,
 * and the curated name is better in every single case.
 */
export function displayBrandOf(
  listing: MarketplaceListing,
  curatedName?: string | null,
): string | null {
  return (curatedName ?? listing.brand)?.trim() || null;
}

/**
 * The spine eyebrow, e.g. `Apparel · Otherwild`.
 *
 * A plain string, not a node, because `SinglePage`/`DetailMasthead` type the
 * eyebrow as `string` — and widening a primitive shared by thirteen types so
 * one of them can put a link in its kicker is the wrong trade. The brand stays
 * clickable in the rail, where `MakerCard` gives it a whole card instead of
 * four words of tinted text.
 */
export function productEyebrow(
  listing: MarketplaceListing,
  curatedName?: string | null,
  departmentName: (slug: string) => string = departmentLabel,
  fallback = 'Marketplace',
): string {
  const dept =
    listing.department && listing.department !== 'other'
      ? departmentName(listing.department)
      : null;
  // When the maker is not the seller (a book's authors, a retailer's brand),
  // the fact strip names it under "By"/"Brand" beside "Sold by"; the eyebrow
  // would only repeat it without saying which role it is.
  const brand = displayBrandOf(listing, curatedName);
  const showBrand = !makerDiffersFromSeller(listing.brand, sellerNameOf(listing, curatedName));
  return [dept, showBrand ? brand : null].filter(Boolean).join(' · ') || fallback;
}

/**
 * The seller, in the rail — rendered only when the listing's brand has no
 * maker page. It used to be a "Maker" card linking
 * `/marketplace/brands/<slug of listing.brand>` regardless, and the page only
 * mounts it when that slug resolved to NO brand, so the link was dead every
 * time it showed (measured 2026-11-27: 165 active listings over 20 brand
 * strings, e.g. a book's author line). It now names the merchant and links its
 * catalogue, which resolves.
 */
export function MakerCard({
  listing,
  curatedName,
}: {
  listing: MarketplaceListing;
  curatedName?: string | null;
}) {
  const { t } = useTranslation();
  const name = sellerNameOf(listing, curatedName);
  if (!name) return null;
  const to = listing.merchant_domain ? `/marketplace/merchants/${listing.merchant_domain}` : null;

  return (
    <SidebarCard
      eyebrow={t('marketplace.seller', 'Seller')}
      title={name}
      className="rounded-panel bg-card p-6 text-card-foreground"
    >
      {to && (
        <LocalizedLink
          to={to}
          className="mt-2 inline-block px-4 py-2 text-xs2 font-bold no-underline transition-colors hover:bg-foreground hover:text-background"
        >
          {t('marketplace.moreFromSeller', 'More from {{name}}', { name })} →
        </LocalizedLink>
      )}
    </SidebarCard>
  );
}
