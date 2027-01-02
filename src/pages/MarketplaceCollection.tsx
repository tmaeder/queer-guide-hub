import { useMemo } from 'react';
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/hooks/useAuth';
import { useMeta } from '@/hooks/useMeta';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { useEntityImageAssets } from '@/hooks/useEntityImageAssets';
import { useMarketplaceCollectionBySlug } from '@/hooks/useMarketplaceCollections';
import { MarketplaceCard } from '@/components/marketplace/MarketplaceCard';
import { MarketplaceMasthead } from '@/components/marketplace/MarketplaceMasthead';
import { DeadEndTrack } from '@/components/transit/DeadEndTrack';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { PageContainer } from '@/components/layout/PageContainer';

const MarketplaceCollection = () => {
  const { t, i18n } = useTranslation();
  const { slug } = useParams<{ slug: string }>();
  const { user } = useAuth();
  const { collection, listings, loading, notFound } = useMarketplaceCollectionBySlug(slug);

  useMeta({
    title: collection?.title ?? t('marketplace.collectionPage.label', 'Collection'),
    description:
      collection?.editor_blurb ??
      collection?.subtitle ??
      t('marketplace.collectionPage.metaFallback', 'A collection on Queer Guide.'),
    canonicalPath: collection ? `/marketplace/collection/${collection.slug}` : undefined,
  });

  useBreadcrumbs(
    collection
      ? [
          { label: t('breadcrumb.marketplace', 'Marketplace'), href: '/marketplace' },
          { label: collection.title },
        ]
      : null,
  );

  const listingIds = useMemo(() => listings.map((l) => l.id), [listings]);
  const { assets } = useEntityImageAssets('marketplace_listing', listingIds, listings);

  if (notFound) {
    return (
      <PageContainer>
        <h1 className="font-display text-display leading-[0.95]">
          {t('marketplace.collectionPage.notFound', 'No such collection.')}
        </h1>
        <p className="mt-4 max-w-reading text-body-lg text-muted-foreground">
          {t(
            'marketplace.collectionPage.notFoundBody',
            'This collection may have moved, or it is not published yet.',
          )}
        </p>
        <DeadEndTrack className="mt-10" label={slug ?? 'Unknown'} type="marketplace" />
        <div className="mt-8">
          <Button asChild>
            <LocalizedLink to="/marketplace" className="no-underline">
              {t('marketplace.collectionPage.back', 'Back to the marketplace')}
            </LocalizedLink>
          </Button>
        </div>
      </PageContainer>
    );
  }

  if (loading || !collection) {
    return (
      <PageContainer className="flex justify-center">
        <TrackLoader label={t('common.loading', 'Loading')} />
      </PageContainer>
    );
  }

  return (
    <div className="min-h-screen">
      <MarketplaceMasthead
        size="page"
        backTo={{ label: t('breadcrumb.marketplace', 'Marketplace'), to: '/marketplace' }}
        eyebrow={t('marketplace.collectionPage.eyebrow', 'Marketplace · Collection')}
        title={collection.title}
        lede={collection.editor_blurb?.trim() || collection.subtitle || undefined}
        count={t('marketplace.collectionPage.items', 'Items: {{n}}', {
          n: listings.length.toLocaleString(i18n?.language),
        })}
        actions={
          listings.length > 0 && (
            <Button asChild variant="outline">
              <a href="#collection-items">
                {t('marketplace.browseCollection', 'Browse the collection')}
              </a>
            </Button>
          )
        }
      >
        {collection.subtitle &&
          collection.editor_blurb?.trim() &&
          collection.subtitle.trim() !== collection.editor_blurb.trim() && (
            <p className="mt-4 max-w-reading text-muted-foreground">{collection.subtitle}</p>
          )}
        {/* When it was published. The table records no curator and no
            per-item reason, so neither is claimed. */}
        {collection.published_at && (
          <p className="mt-4 text-13 text-muted-foreground">
            {t('marketplace.collectionPublished', 'Published {{date}}', {
              date: new Date(collection.published_at).toLocaleDateString(i18n?.language, {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              }),
            })}
          </p>
        )}
      </MarketplaceMasthead>

      <PageContainer id="collection-items">
        {listings.length === 0 ? (
          <p className="text-muted-foreground">
            {t('marketplace.collectionPage.empty', 'Nothing in this collection yet.')}{' '}
            <LocalizedLink to="/marketplace" className="underline underline-offset-4">
              {t('marketplace.collectionPage.browse', 'Browse the marketplace')}
            </LocalizedLink>
          </p>
        ) : (
          <>
            <h2 className="mb-4 text-13 font-normal text-muted-foreground tabular-nums">
              {t('marketplace.resultCount', '{{n}} listings', {
                count: listings.length,
                n: listings.length.toLocaleString(),
                defaultValue_one: '{{n}} listing',
              })}
            </h2>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {listings.map((l, i) => (
                <MarketplaceCard
                  key={l.id}
                  listing={l}
                  imageAsset={assets.get(l.id)}
                  showFavoriteButton={!!user}
                  priority={i < 8}
                />
              ))}
            </div>
          </>
        )}
      </PageContainer>
    </div>
  );
};

export default MarketplaceCollection;
