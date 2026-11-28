import { useEffect } from 'react';
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useDetailMeta } from '@/hooks/useDetailMeta';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { MarketplaceMasthead } from '@/components/marketplace/MarketplaceMasthead';
import { DeadEndTrack } from '@/components/transit/DeadEndTrack';
import { MarketplaceFilteredView } from '@/components/marketplace/MarketplaceFilteredView';
import { GuidesRail } from '@/components/guides/GuidesRail';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { useOrgSlugByDomain } from '@/hooks/useOrganization';
import { useMerchantPublicName } from '@/hooks/useMarketplaceMerchants';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { PageContainer } from '@/components/layout/PageContainer';
import { merchantOrgRedirectPath } from '@/lib/marketplaceListingKind';

export default function MarketplaceMerchant() {
  const { t } = useTranslation();
  const { domain } = useParams<{ domain: string }>();
  const cleanDomain = (domain ?? '').toLowerCase();
  const guessedName = cleanDomain.replace(/^www\./, '').replace(/\.[a-z]{2,}$/, '');
  // The seller's own name when its listings carry a usable one; otherwise the
  // domain-derived guess this page always used (see cleanMerchantName).
  const { data: feedName } = useMerchantPublicName(cleanDomain || undefined);
  const name = feedName ?? guessedName.charAt(0).toUpperCase() + guessedName.slice(1);

  // Sellers now have a unified organization profile — redirect there when one
  // exists. The reader came here to SHOP, so the redirect carries that intent:
  // `?from=shop` tells the organization page the visit is a shopping one, and
  // `#shop` is its catalogue section (useOrganizationDescriptor, id 'shop').
  // Landing on the org's story with the products a long scroll away is what
  // lost the shopping context before.
  const navigate = useLocalizedNavigate();
  const { data: orgSlug } = useOrgSlugByDomain(cleanDomain || undefined);
  useEffect(() => {
    if (orgSlug) navigate(merchantOrgRedirectPath(orgSlug), { replace: true });
  }, [orgSlug, navigate]);

  useDetailMeta({
    status: cleanDomain ? 'ready' : 'notFound',
    notFoundTitle: 'No such merchant.',
    title: cleanDomain ? `${name} — Marketplace` : 'Merchant',
    description: `All listings from ${name} (${cleanDomain}) on Queer Guide.`,
    canonicalPath: cleanDomain ? `/marketplace/merchants/${cleanDomain}` : undefined,
  });

  useBreadcrumbs(
    cleanDomain
      ? [
          { label: t('breadcrumb.marketplace', 'Marketplace'), href: '/marketplace' },
          { label: name },
        ]
      : null,
  );

  if (!cleanDomain) {
    return (
      <PageContainer>
        <h1 className="font-display text-display leading-[0.95]">No such merchant.</h1>
        <p className="mt-4 max-w-reading text-body-lg text-muted-foreground">
          That seller is not listed on this line.
        </p>
        <DeadEndTrack className="mt-10" label="Unknown" type="marketplace" />
        <div className="mt-8">
          <Button asChild>
            <LocalizedLink to="/marketplace/brands" className="no-underline">
              All makers
            </LocalizedLink>
          </Button>
        </div>
      </PageContainer>
    );
  }

  return (
    <div className="min-h-screen">
      <MarketplaceMasthead
        size="page"
        backTo={{ label: 'All makers', to: '/marketplace/brands' }}
        eyebrow="Marketplace · Merchant"
        title={name}
        lede={cleanDomain}
        // The listing count belongs to the grid below, which owns the query.
        count={null}
        actions={
          <>
            <Button asChild>
              <a href="#merchant-listings">{t('marketplace.browseListings', 'Browse listings')}</a>
            </Button>
            <Button asChild variant="outline">
              <a href={`https://${cleanDomain}`} target="_blank" rel="noopener noreferrer">
                Visit merchant site
              </a>
            </Button>
          </>
        }
      />

      <PageContainer id="merchant-listings">
        <MarketplaceFilteredView
          filters={{ merchantDomain: cleanDomain }}
          groupVariants
          emptyTitle="No listings from this merchant yet."
          emptyAction={{ label: 'Browse the marketplace', to: '/marketplace' }}
        />
        {/* AFTER the listings. The rail is not scoped to this merchant (it
            showed Automic Gold and queer reading on Marek+Richard's page), and
            above the grid it pushed the merchant's own goods ~600px down. */}
        <GuidesRail title="Buying guides" filters={{ entityType: 'marketplace', limit: 3 }} />
      </PageContainer>
    </div>
  );
}
