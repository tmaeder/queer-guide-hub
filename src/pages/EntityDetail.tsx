import { useEffect, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ArrowLeft } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { useDetailMeta } from '@/hooks/useDetailMeta';
import { useTrackView } from '@/hooks/useTrackView';
import { useTrackEvent } from '@/hooks/useTrackEvent';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useSlugRedirect, type SlugRedirectConfig } from '@/hooks/useSlugRedirect';
import { GatedDetailFallback } from '@/components/safety/GatedDetailFallback';
import { NotFoundMeta } from '@/components/seo/NotFoundMeta';
import { EntityDetailScroll } from '@/components/entity/EntityDetailScroll';
import { EntitySingle } from '@/components/entity/EntitySingle';
import { useVenueDescriptor } from '@/components/entity/adapters/useVenueDescriptor';
import { useOrganizationDescriptor } from '@/components/entity/adapters/useOrganizationDescriptor';
import { useMilestoneDescriptor } from '@/components/entity/adapters/useMilestoneDescriptor';
import type { EntitySource, EntityDescriptorResult } from '@/components/entity/entityDescriptor';
import { PageContainer } from '@/components/layout/PageContainer';
import { useCulturalContext } from '@/hooks/useCulturalGraph';
import { CulturalContextRail } from '@/components/cultural/CulturalContextRail';

/**
 * Unified detail page. The route fixes `source`; we branch once into a
 * per-source component so each adapter hook is called unconditionally (rules of
 * hooks). Both render the same single-scroll shell.
 */
export default function EntityDetail({ source }: { source: EntitySource }) {
  if (source === 'milestone') return <MilestoneEntityDetail />;
  return source === 'organization' ? <OrgEntityDetail /> : <VenueEntityDetail />;
}

function MilestoneEntityDetail() {
  const { slug } = useParams<{ slug: string }>();
  const { t } = useTranslation();
  const result = useMilestoneDescriptor(slug);
  return (
    <EntityDetailView
      source="milestone"
      slug={slug}
      result={result}
      notFoundNode={<MilestoneNotFound t={t} />}
      notFoundTitle={t('pages.entityDetail.milestoneNotFoundTitle', 'Milestone not found')}
    />
  );
}

function VenueEntityDetail() {
  const { slug } = useParams<{ slug: string }>();
  const { t } = useTranslation();
  const result = useVenueDescriptor(slug);
  return (
    <EntityDetailView
      source="venue"
      slug={slug}
      result={result}
      notFoundNode={<VenueNotFound slug={slug} t={t} />}
      notFoundTitle={t('pages.venueDetail.notFoundTitle', 'Venue not found')}
    />
  );
}

function OrgEntityDetail() {
  const { slug } = useParams<{ slug: string }>();
  const { t } = useTranslation();
  const result = useOrganizationDescriptor(slug);
  return (
    <EntityDetailView
      source="organization"
      slug={slug}
      result={result}
      notFoundNode={<OrgNotFound t={t} />}
      notFoundTitle={t('pages.entityDetail.orgNotFoundTitle', 'Organization not found')}
    />
  );
}

function EntityDetailView({
  source,
  slug,
  result,
  notFoundNode,
  notFoundTitle,
}: {
  source: EntitySource;
  slug: string | undefined;
  result: EntityDescriptorResult;
  notFoundNode: ReactNode;
  notFoundTitle: string;
}) {
  const { descriptor, isLoading, error, notFound } = result;
  const { track } = useTrackEvent();
  const navigate = useLocalizedNavigate();
  const culturalEntityType = source === 'milestone' ? 'milestone' : source;
  const { data: culturalContext = [] } = useCulturalContext(culturalEntityType, descriptor?.id);

  const redirectConfig = REDIRECT_CONFIG[source] ?? NO_REDIRECT_CONFIG;
  const redirectSlug = useSlugRedirect(
    redirectConfig,
    !isLoading && notFound ? (slug ?? null) : null,
  );
  // A shadow organisation folded into its venue (spots P2) leaves its old slug in
  // venue_slug_redirects, so /organizations/<old-slug> lands on the venue page.
  const foldedSlug = useSlugRedirect(
    FOLDED_ORG_REDIRECT,
    source === 'organization' && !isLoading && notFound ? (slug ?? null) : null,
  );
  useEffect(() => {
    if (redirectSlug) navigate(`${redirectConfig.routePrefix}/${redirectSlug}`, { replace: true });
    else if (foldedSlug) navigate(`/venues/${foldedSlug}`, { replace: true });
    // redirectConfig is derived from `source`, which is fixed per instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redirectSlug, foldedSlug, navigate]);

  useDetailMeta({
    // The single owner of this page's robots tag: `descriptor?.meta` carries
    // no `noIndex` of its own, so without this branch a dead slug would clear
    // whatever `NotFoundMeta` (rendered deeper, inside `notFoundNode`) had just
    // set — child effects commit before a parent's, so the parent's `useMeta`
    // call running last would win and strip the noindex right back off.
    status: isLoading ? 'loading' : notFound ? 'notFound' : 'ready',
    notFoundTitle,
    ...(descriptor?.meta ?? {}),
  });
  useTrackView((descriptor?.trackView ?? { type: source }) as Parameters<typeof useTrackView>[0]);

  useEffect(() => {
    // user_events only models venues (entityType union); orgs use recently-viewed.
    if (source === 'venue' && descriptor?.id) {
      track({
        eventType: 'page_view',
        entityType: 'venue',
        entityId: descriptor.id,
        metadata: { name: descriptor.title },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [descriptor?.id]);

  if (!isLoading && notFound) {
    return <GatedDetailFallback entityType={source} slug={slug} notFound={notFoundNode} />;
  }

  // A descriptor that carries `single` has moved to the subway shell; the rest
  // stay on the legacy scroll. Venue moved first (#2777 follow-up) and
  // organisations followed, sharing its layout; milestones are the last on
  // the scroll, and when they move this branch and `EntityDetailScroll` go.
  const detail =
    descriptor?.single || source === 'venue' ? (
      <EntitySingle descriptor={descriptor} loading={isLoading} error={error} />
    ) : (
      <EntityDetailScroll descriptor={descriptor} loading={isLoading} error={error} />
    );
  return (
    <>
      {detail}
      {culturalContext.length > 0 && (
        <PageContainer>
          <CulturalContextRail context={culturalContext} />
        </PageContainer>
      )}
    </>
  );
}

// Merged-duplicate slug-redirect config per source (venue is handled inside
// useVenueDescriptor/fetchVenueWithReviews already). Client-side fallback for
// in-app navigation — the edge middleware handles the SEO-correct 301.
// Dummy config passed for sources with no entry (venue) — oldSlug is always
// null for those, so useSlugRedirect short-circuits before reading these.
const NO_REDIRECT_CONFIG: SlugRedirectConfig & { routePrefix: string } = {
  redirectTable: '',
  redirectIdColumn: '',
  entityTable: '',
  routePrefix: '',
};

const REDIRECT_CONFIG: Partial<Record<EntitySource, SlugRedirectConfig & { routePrefix: string }>> =
  {
    organization: {
      redirectTable: 'org_slug_redirects',
      redirectIdColumn: 'organization_id',
      entityTable: 'organizations',
      routePrefix: '/organizations',
    },
    milestone: {
      redirectTable: 'milestone_slug_redirects',
      redirectIdColumn: 'milestone_id',
      entityTable: 'milestones',
      routePrefix: '/history',
    },
  };

const FOLDED_ORG_REDIRECT: SlugRedirectConfig = {
  redirectTable: 'venue_slug_redirects',
  redirectIdColumn: 'venue_id',
  entityTable: 'venues',
};

const SECTION_SLUGS = ['hotels', 'events', 'news', 'marketplace', 'travel', 'groups', 'resources'];

function VenueNotFound({ slug, t }: { slug: string | undefined; t: TFunction }) {
  const didYouMeanSection = slug && SECTION_SLUGS.includes(slug) ? slug : null;
  return (
    <PageContainer className="text-center">
      <NotFoundMeta title={t('pages.venueDetail.notFoundTitle', 'Venue not found')} />
      <h1 className="text-xl font-bold mb-4">
        {t('pages.venueDetail.notFoundTitle', 'Venue not found')}
      </h1>
      <p className="text-muted-foreground mb-6">
        {t(
          'pages.venueDetail.notFoundBody',
          'No venue matches this URL. It may have been removed or the link is incorrect.',
        )}
      </p>
      {didYouMeanSection && (
        <p className="text-sm mb-6">
          {t('pages.venueDetail.didYouMean', 'Did you mean')}{' '}
          <LocalizedLink to={`/${didYouMeanSection}`} className="underline font-medium">
            /{didYouMeanSection}
          </LocalizedLink>
          ?
        </p>
      )}
      {/* asChild, not a Link wrapping a Button — that nests a <button>
          inside an <a>, which is invalid HTML. */}
      <Button asChild variant="outline">
        <LocalizedLink to="/venues" className="no-underline">
          <ArrowLeft className="w-4 h-4 mr-2" />
          {t('pages.venueDetail.backToVenues', 'Back to Venues')}
        </LocalizedLink>
      </Button>
    </PageContainer>
  );
}

function MilestoneNotFound({ t }: { t: TFunction }) {
  return (
    <PageContainer className="text-center">
      <NotFoundMeta title={t('pages.entityDetail.milestoneNotFoundTitle', 'Milestone not found')} />
      <h1 className="mb-4 text-xl font-bold">
        {t('pages.entityDetail.milestoneNotFoundTitle', 'Milestone not found')}
      </h1>
      <p className="mb-6 text-muted-foreground">
        {t(
          'pages.entityDetail.milestoneNotFoundBody',
          'No milestone matches this URL. It may have been removed or the link is incorrect.',
        )}
      </p>
      <Button asChild variant="outline">
        <LocalizedLink to="/history" className="no-underline">
          <ArrowLeft className="mr-2 h-4 w-4" />
          {t('pages.entityDetail.backToHistory', 'Back to the timeline')}
        </LocalizedLink>
      </Button>
    </PageContainer>
  );
}

function OrgNotFound({ t }: { t: TFunction }) {
  return (
    <PageContainer className="text-center">
      <NotFoundMeta title={t('pages.entityDetail.orgNotFoundTitle', 'Organization not found')} />
      <h1 className="mb-4 text-xl font-bold">
        {t('pages.entityDetail.orgNotFoundTitle', 'Organization not found')}
      </h1>
      <p className="mb-6 text-muted-foreground">
        {t(
          'pages.entityDetail.orgNotFoundBody',
          'No organization matches this URL. It may have been removed or the link is incorrect.',
        )}
      </p>
      <Button asChild variant="outline">
        <LocalizedLink to="/search" className="no-underline">
          <ArrowLeft className="mr-2 h-4 w-4" />
          {t('pages.entityDetail.backToSearch', 'Back to search')}
        </LocalizedLink>
      </Button>
    </PageContainer>
  );
}
