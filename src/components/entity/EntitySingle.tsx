import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { NearbyVenues } from '@/components/venues/NearbyVenues';
import { SimilarItems } from '@/components/discovery/SimilarItems';
import { MoreLikeThisByTag } from '@/components/tags/MoreLikeThisByTag';
import { SinglePage, StickyRailGroup } from '@/components/transit/SinglePage';
import { SingleSectionList, SingleRouteRail } from '@/components/transit/SingleSections';
import { singleSections, useSingleActiveSection } from '@/components/transit/singleSectionModel';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { PageContainer } from '@/components/layout/PageContainer';
import type { EntityDescriptor } from '@/components/entity/entityDescriptor';

/**
 * The subway single, rendered from an `EntityDescriptor`.
 *
 * Sibling of `EntityDetailScroll`, not a replacement: that shell still serves
 * milestones, and this one takes any descriptor that carries
 * a `single` block. Venue moved first because it was already half-migrated —
 * it had `FactGrid`, `HoursTable`, `MapInset` and `NestedEntityCard` inside a
 * hand-rolled layout, which is the worst of both.
 *
 * Sections and route-rail stations come from one filtered array
 * (`singleSectionModel`), so a station cannot outlive the section it points at.
 */
export function EntitySingle({
  descriptor,
  loading,
  error,
}: {
  descriptor: EntityDescriptor | null;
  loading: boolean;
  error: Error | null;
}) {
  useBreadcrumbs(descriptor?.breadcrumbs ?? null);

  const sections = singleSections(
    (descriptor?.sections ?? [])
      .filter((s) => s.when !== false)
      .map((s) => ({
        id: s.id,
        title: s.title ?? s.id,
        // Unwrapped on purpose: a Fragment is never null, so wrapping the
        // render made singleSections() keep a section whose render returned
        // nothing, and the route rail grew a station that scrolled nowhere.
        content: s.render(),
      })),
  );
  const { activeId, select } = useSingleActiveSection(sections);

  if (error) {
    return (
      <PageContainer data-testid="entity-detail-error">
        <Alert variant="destructive">
          <AlertTitle>Failed to load</AlertTitle>
          <AlertDescription>{error.message || 'Something went wrong.'}</AlertDescription>
        </Alert>
      </PageContainer>
    );
  }

  if (loading || !descriptor) {
    return (
      <PageContainer data-testid="entity-detail-loading">
        <TrackLoader label="Loading" />
      </PageContainer>
    );
  }

  const single = descriptor.single ?? {};
  const opening = sections.find((section) => section.id === single.openingSectionId);
  const { related, mobileBar, overlays } = descriptor;

  return (
    <>
      <SinglePage
        type={descriptor.source}
        layout={single.layout}
        headerMedia={single.headerMedia}
        eyebrow={single.eyebrow}
        title={descriptor.title}
        status={single.status}
        lead={single.lead}
        tags={single.tags}
        action={single.action}
        summary={single.summary}
        density={single.density}
        body={
          <>
            {single.bodyLead}
            {/* Contents first: it orients the reading choice, so it sits
                straight under the summary and before every section it lists,
                the opening one included. */}
            <SingleRouteRail
              sections={sections}
              activeId={activeId}
              onNavigate={select}
              orientation="horizontal"
              track={single.track}
              label="Sections"
              className={single.rail ? 'lg:hidden' : undefined}
            />
            {opening && <SingleSectionList sections={[{ ...opening, variant: 'compact' }]} />}
            <SingleSectionList sections={sections.filter((section) => section !== opening)} />
            {single.bodyTail}
          </>
        }
        rail={
          single.rail ? (
            <>
              {single.rail}
              <StickyRailGroup>
                <SingleRouteRail
                  sections={sections}
                  activeId={activeId}
                  onNavigate={select}
                  orientation="vertical"
                  track={single.track}
                  label="Sections"
                  className="hidden lg:block"
                />
              </StickyRailGroup>
            </>
          ) : undefined
        }
        footer={
          related ? (
            <div className="flex flex-col gap-12 pb-28 md:pb-12">
              {related.type === 'venue' ? (
                <NearbyVenues id={related.id} />
              ) : related.type === 'organization' ? (
                // One onward rail: the tag rail repeated SimilarItems' job on
                // organisation pages (two discovery blocks after a support
                // service's contact details).
                <SimilarItems
                  entity={{ type: related.type, id: related.id }}
                  title={related.title}
                />
              ) : (
                <>
                  <SimilarItems
                    entity={{ type: related.type, id: related.id }}
                    title={related.title}
                  />
                  <MoreLikeThisByTag entityType={related.type} entityId={related.id} />
                </>
              )}
            </div>
          ) : undefined
        }
      />
      {overlays}
      {mobileBar}
    </>
  );
}

export default EntitySingle;
