import { boundArticleBody, cleanExcerpt } from '@/utils/htmlDecode';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useParams } from 'react-router';
import { useTrackView } from '@/hooks/useTrackView';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { ShareMenu } from '@/components/share/ShareMenu';
import { SinglePage } from '@/components/transit/SinglePage';
import { DeadEndTrack } from '@/components/transit/DeadEndTrack';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { BrandStoryBlock } from '@/components/marketplace/BrandStoryBlock';
import { BrandMoreFrom } from '@/components/marketplace/BrandMoreFrom';
import { PairsWithRail } from '@/components/marketplace/PairsWithRail';
import { useAuth } from '@/hooks/useAuth';
import { useMarketplace } from '@/hooks/useMarketplace';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useSlugRedirect } from '@/hooks/useSlugRedirect';
import { useDetailMeta } from '@/hooks/useDetailMeta';
import { listingIndexable } from '@/lib/seoMeta';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { toast } from '@/hooks/use-toast';
import { fetchMarketplaceListingBundle, toggleMarketplaceFavorite } from '@/hooks/usePageFetchers';
import { VariantAvailability } from '@/components/marketplace/VariantAvailability';
import {
  type MarketplaceListing,
  type MarketplaceReview,
  MarketplaceBuyBox,
  MarketplaceContent,
  ProductFacts,
  ProductTags,
  ProductStats,
  ProductAdminRow,
  CommunityTags,
  MakerCard,
  RatingRings,
  productEyebrow,
} from './MarketplaceItemDetail.parts';
import { MarketplaceGallery } from '@/components/marketplace/MarketplaceGallery';
import { useMarketplaceBrand } from '@/hooks/useMarketplaceBrands';
import { brandSlug } from '@/lib/marketplaceTaxonomy';
import { formatListingPrice } from '@/components/marketplace/marketplaceHelpers';
import type { ListingTag, ListingVariantRow } from '@/hooks/usePageFetchers';
import { FeaturedInGuides } from '@/components/guides/FeaturedInGuides';
import { PageContainer } from '@/components/layout/PageContainer';
import { localizedField, type I18nMap } from '@/lib/localizeContent';
import {
  descriptionRemainder,
  hidesStockState,
  listingOfferKind,
} from '@/lib/marketplaceListingKind';
import { VariantOptionsList } from '@/components/marketplace/VariantOptionsList';

interface ListingBundle {
  listing: MarketplaceListing;
  reviews: MarketplaceReview[];
  isFavorited: boolean;
  tags: ListingTag[];
  variants: ListingVariantRow[];
}

async function fetchListingBundle(
  slug: string,
  userId: string | undefined,
): Promise<ListingBundle | null> {
  return fetchMarketplaceListingBundle<MarketplaceListing, MarketplaceReview>(slug, userId);
}

// Generic / placeholder category values that carry no information — never shown
// as a breadcrumb crumb.
const GENERIC_CATEGORIES = new Set([
  'products',
  'product',
  'uncategorized',
  'other',
  'misc',
  'general',
  'all',
  'none',
]);

/** Turn a raw listing.category into a clean, linked breadcrumb crumb, or null. */
function buildCategoryCrumb(
  category: string | null | undefined,
): { label: string; href: string } | null {
  const raw = category?.trim();
  if (!raw || GENERIC_CATEGORIES.has(raw.toLowerCase())) return null;
  const label = raw.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return { label, href: `/marketplace/category/${encodeURIComponent(raw.toLowerCase())}` };
}

/**
 * A single listing — /marketplace/:slug.
 *
 * Moved off `EntityDetailLayout`, which is the legacy TABBED shell (its own
 * sibling `EntityDetailScroll` documents it as such). It was rendering a tab
 * bar over exactly one tab — pure chrome — and dragging in Radix Tabs, an
 * AnimatePresence crossfade and a motion scroll bar to do it. `SinglePage` is
 * the spine `src/config/singleModules.ts` already specifies for this type.
 *
 * THE PRIMARY CTA IS RENDERED TWICE, deliberately. `SinglePage`'s rail collapses
 * BELOW the body on mobile, so a phone reader would otherwise pass the gallery,
 * the facts, the description and the reviews before finding a way to buy. The
 * masthead `action` slot carries price + CTA; the rail carries the full buy box.
 * Only the rail copy fires the affiliate impression beacon (`compact` suppresses
 * it), so the duplicate does not double-count.
 */
export default function MarketplaceItemDetail() {
  const { slug } = useParams<{ slug: string }>();
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const navigate = useLocalizedNavigate();
  const { incrementViews } = useMarketplace();
  const [isFavorited, setIsFavorited] = useState(false);

  const { data, isLoading, error, refetch } = useQuery<ListingBundle | null>({
    queryKey: ['marketplace-detail', slug, user?.id ?? null],
    enabled: Boolean(slug),
    staleTime: 60_000,
    queryFn: () => fetchListingBundle(slug!, user?.id),
  });

  const listing = data?.listing ?? null;

  // Merged-duplicate slug redirect (marketplace_slug_redirects); client-side
  // fallback for in-app navigation — the edge middleware handles the 301.
  const redirectListingSlug = useSlugRedirect(
    {
      redirectTable: 'marketplace_slug_redirects',
      redirectIdColumn: 'listing_id',
      entityTable: 'marketplace_listings',
    },
    !isLoading && !listing ? (slug ?? null) : null,
  );
  useEffect(() => {
    if (redirectListingSlug) navigate(`/marketplace/${redirectListingSlug}`, { replace: true });
  }, [redirectListingSlug, navigate]);
  useTrackView({
    type: 'marketplace',
    slug: listing?.slug,
    title: listing?.title,
    image: listing?.images?.[0],
  });
  const reviews = data?.reviews ?? [];

  // The curated brand name. Costs NO extra request: BrandStoryBlock further
  // down this same page already calls `useMarketplaceBrand` with this exact
  // slug, so react-query serves both from one cache entry. Without it the page
  // contradicts itself — "Take me to tomboyx" beside a "TomboyX" heading.
  const { data: curatedBrand } = useMarketplaceBrand(
    listing?.brand ? (brandSlug(listing.brand) ?? undefined) : undefined,
  );
  const curatedName = curatedBrand?.display_name ?? null;

  const productJsonLd = listing
    ? {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: listing.title,
        description: listing.description ?? undefined,
        image: listing.images && listing.images.length > 0 ? listing.images : undefined,
        sku: listing.id,
        // Curated name here too — this is what Google indexes as the brand.
        brand:
          curatedName || listing.brand || listing.business_name
            ? { '@type': 'Brand', name: curatedName || listing.brand || listing.business_name }
            : undefined,
        ...(reviews.length > 0
          ? {
              aggregateRating: {
                '@type': 'AggregateRating',
                ratingValue: (reviews.reduce((s, r) => s + r.rating, 0) / reviews.length).toFixed(
                  1,
                ),
                reviewCount: reviews.length,
              },
            }
          : {}),
        ...(listing.price
          ? {
              offers: {
                '@type': 'Offer',
                price: listing.price,
                priceCurrency: (listing.currency ?? 'USD').toUpperCase(),
                availability:
                  listing.in_stock === false
                    ? 'https://schema.org/OutOfStock'
                    : 'https://schema.org/InStock',
                url: listing.affiliate_url ?? listing.external_url ?? listing.website ?? undefined,
              },
            }
          : {}),
      }
    : undefined;

  useDetailMeta({
    status: isLoading ? 'loading' : !listing ? 'notFound' : 'ready',
    notFoundTitle: t('pages.marketplaceDetail.notFound', 'No listing here.'),
    title: listing?.title,
    description: listing?.description?.slice(0, 160),
    ogTitle: listing?.title,
    ogImage: listing?.images?.[0],
    canonicalPath: listing?.slug ? `/marketplace/${listing.slug}` : undefined,
    jsonLd: productJsonLd,
    noIndex: listing ? !listingIndexable(listing) : undefined,
  });

  const categoryCrumb = buildCategoryCrumb(listing?.category);
  useBreadcrumbs(
    listing
      ? [
          { label: t('breadcrumb.marketplace', 'Marketplace'), href: '/marketplace' },
          ...(categoryCrumb ? [categoryCrumb] : []),
          { label: listing.title },
        ]
      : null,
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    if (data) setIsFavorited(data.isFavorited);
  }, [data]);

  useEffect(() => {
    if (listing?.id) incrementViews(listing.id);
  }, [listing?.id, incrementViews]);

  useEffect(() => {
    if (error) {
      toast({
        title: t('common.error', 'Error'),
        description: t('pages.marketplaceDetail.loadFailed', 'Failed to load listing details.'),
        variant: 'destructive',
      });
    }
  }, [error, t]);

  const handleToggleFavorite = async () => {
    if (!user) {
      toast({
        title: t('pages.marketplaceDetail.authRequired', 'Authentication required'),
        description: 'Please sign in to favorite items',
        variant: 'destructive',
      });
      return;
    }
    if (!listing) return;

    try {
      const { error: toggleErr } = await toggleMarketplaceFavorite(
        listing.id,
        user.id,
        isFavorited,
      );
      if (toggleErr) throw toggleErr;
      setIsFavorited(!isFavorited);
      toast({ title: isFavorited ? 'Removed from favorites' : 'Added to favorites' });
    } catch (e) {
      console.error('Error toggling favorite:', e);
      toast({ title: 'Error', description: 'Failed to update favorites', variant: 'destructive' });
    }
  };

  if (isLoading) {
    return (
      <PageContainer className="flex justify-center">
        <TrackLoader label={t('common.loading', 'Loading')} />
      </PageContainer>
    );
  }

  if (!listing) {
    return (
      <PageContainer>
        <h1 className="font-display text-display leading-[0.95]">
          {t('pages.marketplaceDetail.notFound', 'No listing here.')}
        </h1>
        <p className="mt-4 max-w-reading text-body-lg text-muted-foreground">
          {t(
            'pages.marketplaceDetail.notFoundLede',
            'This listing has been removed, or the link was mistyped.',
          )}
        </p>
        <DeadEndTrack className="mt-10" label={slug ?? 'Unknown'} type="marketplace" />
        <div className="mt-8 flex flex-wrap gap-2">
          <Button asChild>
            <LocalizedLink to="/marketplace" className="no-underline">
              {t('pages.marketplaceDetail.backToMarketplace', 'Back to the marketplace')}
            </LocalizedLink>
          </Button>
        </div>
      </PageContainer>
    );
  }

  const averageRating = reviews.length
    ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length
    : 0;
  const tags = data?.tags ?? [];
  const variants = data?.variants ?? [];
  const price = formatListingPrice(listing);
  // ONE home for the description. The masthead shows its opening only when the
  // body can continue from where it stops (or when the opening IS the whole
  // text). When the opening is a cut-down copy the body cannot continue from —
  // an ellipsis, or `cleanExcerpt` reshaping the text — the body prints the full
  // description and the lead stays empty; otherwise a phone reader met the
  // first 240 characters twice.
  const leadCandidate = boundArticleBody(cleanExcerpt(listing.description ?? ''), 240).text;
  const opening =
    listing.description &&
    descriptionRemainder(listing.description, leadCandidate) === listing.description.trim()
      ? ''
      : leadCandidate;
  // DetailMasthead takes a scalar `title` prop, so localization happens here
  // where the row is still in scope. Gallery alt text uses the same string.
  const displayTitle = localizedField(listing.title, listing.title_i18n as I18nMap, i18n.language);

  // Bordered ink chip, never a filled track colour — availability is a state,
  // and colour on this page is wayfinding.
  const kind = listingOfferKind(listing);
  const status = hidesStockState(kind)
    ? undefined
    : listing.in_stock === true
      ? t('marketplace.inStock', 'In stock')
      : listing.in_stock === false
        ? t('marketplace.outOfStock', 'Out of stock')
        : undefined;

  const body = (
    <>
      <MarketplaceGallery listingId={listing.id} images={listing.images} title={displayTitle} />
      <ProductFacts
        listing={listing}
        curatedName={curatedName}
        colorsShownAsVariants={
          new Set(variants.map((v) => v.option_color).filter(Boolean)).size > 1
        }
      />
      {variants.length > 0 && <VariantAvailability variants={variants} />}
      {variants.length > 1 && kind !== 'product' && (
        <VariantOptionsList variants={variants} currency={listing.currency} />
      )}
      <MarketplaceContent
        listing={listing}
        reviews={reviews}
        onContentUpdated={refetch}
        opening={opening}
      />
      <div className="flex flex-col gap-4 empty:hidden">
        <CommunityTags listing={listing} />
        {/* Attribute chips ("Occasion: Everyday") describe goods; on a
            service or ticket they only add noise. */}
        {kind === 'product' && <ProductTags tags={tags} department={listing.department} />}
      </div>
      <FeaturedInGuides entityType="marketplace" entityId={listing.id} />
      {/* NOT wrapped in a SingleSection: BrandStoryBlock renders its own
          `#brand-story` h2, and nesting it would put two headings on one
          block — the second one silently outranking the first. */}
      <BrandStoryBlock listing={listing} />
    </>
  );

  // Recommendations go in the footer slot, after the rail. On a phone the rail
  // reflows under the body, so with these in the body a reader passed sixteen
  // other products before the shipping, contact and full price block of the
  // one they opened. Self-hiding: both return null when they have nothing.
  const recommendations = (
    <>
      <BrandMoreFrom listing={listing} curatedName={curatedName} />
      {/* A same-department rail suits goods. On a service, ticket or add-on
          it surfaced package protection and classified ads; the seller's own
          offerings (BrandMoreFrom) are the relevant continuation there. */}
      {kind === 'product' && <PairsWithRail listing={listing} />}
    </>
  );

  const rail = (
    <>
      <MarketplaceBuyBox listing={listing} curatedName={curatedName} />
      {/* Only when there is no curated brand. With one, BrandStoryBlock and
          BrandMoreFrom already present the maker in the body, and on a phone
          — where this rail reflows UNDER the body — the card arrived as a third
          copy right after them. Without one, BrandStoryBlock renders nothing
          and this card (which can fall back to the merchant page) is the only
          way to the seller. Same react-query entry, so no extra request. */}
      {!curatedBrand && <MakerCard listing={listing} curatedName={curatedName} />}
      <ProductStats listing={listing} />
      <ProductAdminRow listing={listing} onSaved={refetch} />
    </>
  );

  return (
    <SinglePage
      type="marketplace"
      density="compact"
      eyebrow={productEyebrow(listing, curatedName)}
      title={displayTitle}
      status={status}
      lead={
        <span className="flex flex-col gap-2">
          {/* From lg the rail's buy box sits beside this with the same price,
              so the masthead copy is a phone-and-tablet affordance only. */}
          <span className="flex flex-wrap items-center gap-4">
            <span className="font-display text-headline leading-none tabular-nums lg:hidden">
              {price.primary}
            </span>
            {averageRating > 0 && (
              <span className="flex items-center gap-2 text-15">
                <RatingRings value={averageRating} />
                <span className="tabular-nums">
                  {averageRating.toFixed(1)} ({reviews.length})
                </span>
              </span>
            )}
          </span>
          {opening && <span className="break-words">{opening}</span>}
        </span>
      }
      action={
        <>
          {/* Hidden from lg, where the rail's buy box sits beside the photo
              with the same price and the same button: two identical CTAs side
              by side above the fold. Below lg the rail reflows under the body,
              so this copy is the only one a phone reader meets early. */}
          <div className="w-full sm:w-auto lg:hidden">
            <MarketplaceBuyBox listing={listing} compact curatedName={curatedName} />
          </div>
          <Button variant="outline" onClick={handleToggleFavorite}>
            {isFavorited ? t('common.saved', 'Saved') : t('common.save', 'Save')}
          </Button>
          <ShareMenu
            url={window.location.href}
            title={listing.title}
            size="default"
            label={t('common.share', 'Share')}
            entity={{
              entity_table: 'marketplace_listings',
              entity_id: listing.id,
              title: listing.title,
              subtitle: listing.brand ?? null,
              image_url: listing.images?.[0] ?? null,
              path: `/marketplace/${listing.slug ?? listing.id}`,
              // Adult/explicit listings travel as a title-only card: no product
              // photo in a chat thread the recipient may open in public.
              gated: listing.content_rating === 'adult' || listing.content_rating === 'explicit',
            }}
          />
          {listing.shipping_available && listing.shipping_info && (
            <Button asChild variant="ghost">
              <a href="#listing-shipping">{t('marketplace.shipping', 'Shipping')}</a>
            </Button>
          )}
        </>
      }
      body={body}
      rail={rail}
      footer={recommendations}
    />
  );
}
